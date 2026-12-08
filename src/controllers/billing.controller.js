const { Billing, Enquiry, Subject, BillingPaymentHistory } = require('../models');
const { Formidable } = require('formidable');
const fs = require('fs').promises;
const { uploadImage } = require('../utils/cloudinary');

const INVOICE_NUMBER_PATTERN = /^NQA-\d{10}$/;

const formatInvoiceNumber = (id, createdAt = new Date()) => {
  const year = new Date(createdAt).getFullYear();
  return `NQA-${year}${String(id).padStart(6, '0')}`;
};

const getValidInvoiceNumber = (invoiceNumber) => {
  if (invoiceNumber === undefined || invoiceNumber === null || invoiceNumber === '') {
    return undefined;
  }

  const trimmedInvoiceNumber = String(invoiceNumber).trim();
  return INVOICE_NUMBER_PATTERN.test(trimmedInvoiceNumber) ? trimmedInvoiceNumber : null;
};

const toMoney = (value) => {
  const parsed = parseFloat(value);
  return Number.isNaN(parsed) ? 0 : parseFloat(parsed.toFixed(2));
};

const toOptionalMoney = (value) => {
  if (value === undefined || value === null || value === '') {
    return undefined;
  }

  const parsed = parseFloat(value);
  return Number.isNaN(parsed) ? undefined : parseFloat(parsed.toFixed(2));
};

const getAmountFromValue = (value) => {
  if (value === undefined || value === null) {
    return undefined;
  }

  if (typeof value !== 'object') {
    return toOptionalMoney(value);
  }

  return toOptionalMoney(
    value.fee ??
    value.fees ??
    value.amount ??
    value.cost ??
    value.packageCost ??
    value.value
  );
};

const getTargetedSubjectFee = (targetedFees, subjectId) => {
  if (!targetedFees) {
    return undefined;
  }

  const candidates = targetedFees.subjects || targetedFees.subjectFees || targetedFees;

  if (Array.isArray(candidates)) {
    const match = candidates.find((item) => Number(item.subjectId ?? item.id) === Number(subjectId));
    return getAmountFromValue(match);
  }

  if (typeof candidates === 'object') {
    return getAmountFromValue(candidates[subjectId] ?? candidates[String(subjectId)]);
  }

  return undefined;
};

const getTargetedPackageFee = (targetedFees) => {
  if (!targetedFees) {
    return undefined;
  }

  return getAmountFromValue(
    targetedFees.package ??
    targetedFees.packageFee ??
    targetedFees.packageCost ??
    targetedFees.total ??
    targetedFees.totalFees
  );
};

const getDraftPackageCost = (enquiry) => {
  const selectedSubjectIds = Array.isArray(enquiry.subjectIds) ? enquiry.subjectIds : [];

  if (selectedSubjectIds.length > 0) {
    const subjectTotal = selectedSubjectIds.reduce((sum, subjectId) => {
      return sum + toMoney(getTargetedSubjectFee(enquiry.targetedFees, subjectId));
    }, 0);

    if (subjectTotal > 0) {
      return parseFloat(subjectTotal.toFixed(2));
    }
  }

  return getTargetedPackageFee(enquiry.targetedFees) || 0;
};

const sameSubjectSelection = (left = [], right = []) => {
  const normalize = (value) => [...new Set((Array.isArray(value) ? value : [value]).filter(Boolean).map(Number))].sort((a, b) => a - b);
  return JSON.stringify(normalize(left)) === JSON.stringify(normalize(right));
};

const sameSubjectPayments = (existingBreakdown = [], newBreakdown = []) => {
  if (!Array.isArray(existingBreakdown) || existingBreakdown.length !== newBreakdown.length) {
    return false;
  }

  return newBreakdown.every((subject) => {
    const existing = existingBreakdown.find((item) => Number(item.subjectId) === Number(subject.subjectId));
    return existing && toMoney(existing.paid) === toMoney(subject.paid);
  });
};

const sameOptionalValue = (left, right) => (left || null) === (right || null);

const isSameImmediatePayment = (payment, payload) => {
  if (!payment) {
    return false;
  }

  const createdAt = new Date(payment.createdAt).getTime();
  const isRecent = Number.isFinite(createdAt) && Date.now() - createdAt < 30000;

  return isRecent &&
    toMoney(payment.amountPaid) === toMoney(payload.amountPaid) &&
    sameOptionalValue(payment.paymentMode, payload.paymentMode) &&
    sameOptionalValue(payment.transaction_id, payload.transaction_id) &&
    sameOptionalValue(payment.denomination, payload.denomination) &&
    sameOptionalValue(payment.posReceiptUrl, payload.posReceiptUrl);
};

/**
 * CREATE or UPDATE Billing (COMBINED API - Package or Individual Subjects)
 */
exports.createOrUpdateBilling = async (req, res) => {
  try {
    const {
      enquiryId,
      packageCost,
      amountPaid,
      discount,
      gst,
      subjectIds = [],
      transaction_id,
      paymentMode,
      denomination,
      posReceiptUrl,
      invoiceNumber,
      subjectPayments = [],
    } = req.body;

    const validInvoiceNumber = getValidInvoiceNumber(invoiceNumber);
    if (validInvoiceNumber === null) {
      return res.status(400).json({ message: 'Invoice number must use format NQA-YYYY000001' });
    }

    let packageType = req.body.packageType;
    if (typeof packageType !== 'string' || !packageType.trim()) {
      packageType = 'package';
    } else {
      packageType = packageType.trim().toLowerCase();
    }

    // Validate required fields
    if (!enquiryId) {
      return res.status(400).json({ message: 'Enquiry ID is required' });
    }

    // Check if enquiry exists
    const enquiry = await Enquiry.findByPk(enquiryId);
    if (!enquiry) {
      return res.status(404).json({ message: 'Enquiry not found' });
    }

    let billing = await Billing.findOne({ where: { enquiryId } });
    const isUnpaidIntern = Boolean(enquiry.isUnpaidIntern);

    // CASE 1: Package-based billing
    if (packageType === 'package') {
      const finalDiscount = isUnpaidIntern ? 0 : toMoney(discount);
      const gstPercentage = isUnpaidIntern ? 0 : toMoney(gst);
      const currentPackageCost = billing ? toOptionalMoney(billing.packageCost) : undefined;
      const requestedPackageCost = toOptionalMoney(packageCost);
      const requestedAmountPaid = toOptionalMoney(amountPaid);
      const resolvedPackageCost = isUnpaidIntern
        ? 0
        : requestedPackageCost !== undefined
          ? requestedPackageCost
          : currentPackageCost !== undefined
            ? currentPackageCost
            : requestedAmountPaid !== undefined
              ? requestedAmountPaid
              : undefined;

      if (resolvedPackageCost === undefined) {
        return res.status(400).json({ message: 'Package cost is required for a new billing record' });
      }

      const finalAmountPaid = isUnpaidIntern ? 0 : (requestedAmountPaid !== undefined ? requestedAmountPaid : 0);
      const costAfterDiscount = resolvedPackageCost - finalDiscount;
      const gstAmount = costAfterDiscount * (gstPercentage / 100);
      const totalCost = costAfterDiscount;
      const balance = Math.max(0, parseFloat((totalCost - finalAmountPaid).toFixed(2)));

      if (billing) {
        // ACCUMULATE the new payment with existing amount paid (reset to 0 for unpaid intern)
        const newTotalAmountPaid = isUnpaidIntern
          ? 0
          : parseFloat((parseFloat(billing.amountPaid) + finalAmountPaid).toFixed(2));
        const newBalance = isUnpaidIntern
          ? 0
          : Math.max(0, parseFloat((totalCost - newTotalAmountPaid).toFixed(2)));

        billing.packageCost = resolvedPackageCost;
        billing.amountPaid = newTotalAmountPaid;
        billing.discount = finalDiscount;
        billing.gst = gstPercentage;
        billing.gstAmount = parseFloat(gstAmount.toFixed(2));
        billing.balance = newBalance;
        billing.packageType = 'package';
        if (transaction_id !== undefined) {
          billing.transaction_id = transaction_id;
        }
        billing.subjectIds = null;
        billing.subjectWiseBreakdown = null;
        await billing.save();

        if (finalAmountPaid > 0) {
          await BillingPaymentHistory.create({
            billingId: billing.id,
            amountPaid: finalAmountPaid,
            paymentMode: paymentMode || null,
            transaction_id: transaction_id || null,
            denomination: denomination || null,
            posReceiptUrl: posReceiptUrl || null,
          });
        }

        return res.status(200).json({
          message: 'Billing updated successfully',
          billing,
        });
      }

      const billingPayload = {
        enquiryId,
        packageCost: resolvedPackageCost,
        amountPaid: finalAmountPaid,
        discount: finalDiscount,
        gst: gstPercentage,
        gstAmount: parseFloat(gstAmount.toFixed(2)),
        balance: parseFloat(balance.toFixed(2)),
        packageType: 'package',
        transaction_id,
      };

      if (validInvoiceNumber !== undefined) {
        billingPayload.invoiceNumber = validInvoiceNumber;
      }

      billing = await Billing.create(billingPayload);

      if (finalAmountPaid > 0) {
        await BillingPaymentHistory.create({
          billingId: billing.id,
          amountPaid: finalAmountPaid,
          paymentMode: paymentMode || null,
          transaction_id: transaction_id || null,
          denomination: denomination || null,
          posReceiptUrl: posReceiptUrl || null,
        });
      }

      return res.status(201).json({
        message: 'Billing created successfully',
        billing,
      });
    }

    // CASE 2: Individual subjects billing
    else if (packageType === 'individual') {
      if (!subjectIds || subjectIds.length === 0) {
        return res.status(400).json({ message: 'Subject IDs are required for individual billing' });
      }

      const normalizedSubjectPayments = Array.isArray(subjectPayments) ? subjectPayments : [];
      const requestedPackageCost = toOptionalMoney(packageCost);

      // Fetch all subjects to get their fees
      const subjects = await Subject.findAll({
        where: { id: subjectIds }
      });

      if (subjects.length === 0) {
        return res.status(404).json({ message: 'No subjects found' });
      }

      // Build subject-wise breakdown
      const breakdown = subjects.map(subject => {
        if (isUnpaidIntern) {
          return {
            subjectId: subject.id,
            subjectName: subject.name,
            fee: 0,
            paid: 0,
            balance: 0
          };
        }
        const subjectPayment = normalizedSubjectPayments.find(p => Number(p.subjectId) === Number(subject.id)) || {};
        const fee = getAmountFromValue(subjectPayment) ??
          getTargetedSubjectFee(enquiry.targetedFees, subject.id) ??
          (subjects.length === 1 ? requestedPackageCost : undefined) ??
          toMoney(subject.fees);
        const paid = toMoney(subjectPayment.amountPaid);
        const subBalance = fee - paid;

        return {
          subjectId: subject.id,
          subjectName: subject.name,
          fee: fee,
          paid: parseFloat(paid.toFixed(2)),
          balance: parseFloat(subBalance.toFixed(2))
        };
      });

      // Calculate totals
      const totalPackageCost = isUnpaidIntern ? 0 : breakdown.reduce((sum, b) => sum + b.fee, 0);
      const totalAmountPaid = isUnpaidIntern ? 0 : breakdown.reduce((sum, b) => sum + b.paid, 0);
      const finalDiscount = isUnpaidIntern ? 0 : toMoney(discount);
      const gstPercentage = isUnpaidIntern ? 0 : toMoney(gst);

      const costAfterDiscount = totalPackageCost - finalDiscount;
      const gstAmount = costAfterDiscount * (gstPercentage / 100);
      const totalCost = costAfterDiscount;  // Package cost already includes GST
      const balance = Math.max(0, totalCost - totalAmountPaid);

      if (billing) {
        const isDuplicateFirstSubjectPayment =
          !isUnpaidIntern &&
          billing.packageType === 'individual' &&
          toMoney(billing.amountPaid) === toMoney(totalAmountPaid) &&
          sameSubjectSelection(billing.subjectIds, subjectIds) &&
          sameSubjectPayments(billing.subjectWiseBreakdown, breakdown);

        if (isDuplicateFirstSubjectPayment) {
          return res.status(200).json({
            message: 'Billing already recorded successfully',
            billing,
          });
        }

        // ACCUMULATE the new payment with existing amount paid (reset to 0 for unpaid intern)
        const newTotalAmountPaidIndividual = isUnpaidIntern
          ? 0
          : parseFloat((parseFloat(billing.amountPaid) + parseFloat(totalAmountPaid)).toFixed(2));
        const newBalanceIndividual = isUnpaidIntern
          ? 0
          : Math.max(0, parseFloat((totalCost - newTotalAmountPaidIndividual).toFixed(2)));

        billing.packageCost = parseFloat(totalPackageCost.toFixed(2));
        billing.amountPaid = newTotalAmountPaidIndividual;
        billing.discount = finalDiscount;
        billing.gst = gstPercentage;
        billing.gstAmount = parseFloat(gstAmount.toFixed(2));
        billing.balance = newBalanceIndividual;
        billing.packageType = 'individual';
        if (transaction_id !== undefined) {
          billing.transaction_id = transaction_id;
        }
        billing.subjectIds = subjectIds;
        billing.subjectWiseBreakdown = breakdown;
        await billing.save();

        return res.status(200).json({
          message: 'Billing updated successfully',
          billing,
        });
      } else {
        const billingPayload = {
          enquiryId,
          packageCost: parseFloat(totalPackageCost.toFixed(2)),
          amountPaid: parseFloat(totalAmountPaid.toFixed(2)),
          discount: finalDiscount,
          gst: gstPercentage,
          gstAmount: parseFloat(gstAmount.toFixed(2)),
          balance: parseFloat(balance.toFixed(2)),
          packageType: 'individual',
          transaction_id,
          subjectIds: subjectIds,
          subjectWiseBreakdown: breakdown,
        };

        if (validInvoiceNumber !== undefined) {
          billingPayload.invoiceNumber = validInvoiceNumber;
        }

        billing = await Billing.create(billingPayload);

        return res.status(201).json({
          message: 'Billing created successfully',
          billing,
        });
      }
    }

    return res.status(400).json({ message: 'Invalid packageType. Use "package" or "individual"' });

  } catch (error) {
    console.error('Billing Create/Update Error:', error);
    res.status(500).json({
      message: 'Server error',
      error: error.message
    });
  }
};

/**
 * GET Billing by Enquiry ID
 */
exports.getBillingByEnquiryId = async (req, res) => {
  try {
    const { enquiryId } = req.params;
    res.set('Cache-Control', 'no-store');

    // Check if enquiry exists
    const enquiry = await Enquiry.findByPk(enquiryId);
    if (!enquiry) {
      return res.status(404).json({ message: 'Enquiry not found' });
    }

    const billing = await Billing.findOne({
      where: { enquiryId },
      include: [
        {
          model: require('../models').Enquiry,
          as: 'enquiry',
          attributes: ['id', 'name', 'email', 'phone'],
        },
        {
          model: BillingPaymentHistory,
          as: 'paymentHistory',
          order: [['createdAt', 'ASC']],
        },
      ],
    });

    if (!billing) {
      const maxBillingId = await Billing.max('id');
      const nextInvoiceNumber = formatInvoiceNumber((maxBillingId || 0) + 1);
      const draftPackageCost = enquiry.isUnpaidIntern ? 0 : getDraftPackageCost(enquiry);

      return res.status(200).json({
        id: null,
        enquiryId,
        invoiceNumber: nextInvoiceNumber,
        packageCost: draftPackageCost,
        amountPaid: 0,
        discount: 0,
        gst: 0,
        gstAmount: 0,
        balance: draftPackageCost,
        packageType: 'package',
        transaction_id: null,
        subjectIds: [],
        subjectWiseBreakdown: [],
        enquiry: {
          id: enquiry.id,
          name: enquiry.name,
          email: enquiry.email,
          phone: enquiry.phone,
        },
        paymentHistory: [],
        message: 'Billing record not found for this enquiry',
      });
    }

    const billingData = billing.toJSON();
    billingData.invoiceNumber = billingData.invoiceNumber || formatInvoiceNumber(billing.id, billing.createdAt);

    res.json(billingData);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Server error' });
  }
};

/**
 * GET all Billings
 */
exports.getAllBillings = async (req, res) => {
  try {
    const billings = await Billing.findAll({
      include: [
        {
          model: require('../models').Enquiry,
          as: 'enquiry',
          attributes: ['id', 'name', 'email', 'phone'],
        },
        {
          model: BillingPaymentHistory,
          as: 'paymentHistory',
          order: [['createdAt', 'ASC']],
        },
      ],
      order: [['createdAt', 'DESC']],
    });

    res.json(billings);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Server error' });
  }
};

/**
 * GET Billing by ID
 */
exports.getBillingById = async (req, res) => {
  try {
    const billing = await Billing.findByPk(req.params.id, {
      include: [
        {
          model: require('../models').Enquiry,
          as: 'enquiry',
          attributes: ['id', 'name', 'email', 'phone'],
        },
        {
          model: BillingPaymentHistory,
          as: 'paymentHistory',
          order: [['createdAt', 'ASC']],
        },
      ],
    });

    if (!billing) {
      return res.status(404).json({
        message: 'Billing not found',
      });
    }

    res.json(billing);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Server error' });
  }
};


// exports.updateBilling = async (req, res) => {
//   try {
//     const { id } = req.params;
//     const { 
//       packageCost, 
//       amountPaid, 
//       discount, 
//       gst,
//       packageType,
//       subjectIds = [],
//       subjectPayments = [] // Array of {subjectId, amountPaid}
//     } = req.body;

//     // Find billing record
//     const billing = await Billing.findByPk(id);
//     if (!billing) {
//       return res.status(404).json({ message: 'Billing not found' });
//     }

//     // Validate amountPaid
//     if (amountPaid === undefined) {
//       return res.status(400).json({ message: 'Amount paid is required' });
//     }

//     // Use provided values or fall back to existing database values
//     const finalPackageCost = packageCost !== undefined ? packageCost : billing.packageCost;
//     const finalDiscount = discount !== undefined ? discount : billing.discount;
//     const finalGst = gst !== undefined ? gst : billing.gst;
//     const finalPackageType = packageType !== undefined ? packageType : billing.packageType;

//     // CASE 1: Package-based billing
//     if (finalPackageType === 'package') {
//       const costAfterDiscount = parseFloat(finalPackageCost) - parseFloat(finalDiscount);
//       // GST calculation - using the fixed formula for inclusive pricing
//       const gstAmount = costAfterDiscount > 0 ? 
//         parseFloat((costAfterDiscount * (parseFloat(finalGst) / (100 + parseFloat(finalGst)))).toFixed(2)) : 0;
//       const totalCost = costAfterDiscount;

//       // ACCUMULATE the new payment with existing amount paid
//       const newTotalAmountPaid = parseFloat((parseFloat(billing.amountPaid) + parseFloat(amountPaid)).toFixed(2));
//       let newBalance = parseFloat((totalCost - newTotalAmountPaid).toFixed(2));

//       // Cap balance at 0 (no negative balances)
//       if (newBalance < 0) {
//         newBalance = 0;
//       }

//       await billing.update({
//         packageCost: finalPackageCost,
//         amountPaid: newTotalAmountPaid,
//         discount: finalDiscount,
//         gst: finalGst,
//         gstAmount: gstAmount,
//         balance: newBalance,
//         packageType: 'package',
//         subjectIds: null,
//         subjectWiseBreakdown: null,
//       });

//       return res.status(200).json({
//         message: 'Billing updated successfully',
//         billing: await Billing.findByPk(id),
//       });
//     }

//     // CASE 2: Individual subjects billing
//     else if (finalPackageType === 'individual') {
//       const subjectIdsToUse = subjectIds && subjectIds.length > 0 ? subjectIds : billing.subjectIds;

//       if (!subjectIdsToUse || subjectIdsToUse.length === 0) {
//         return res.status(400).json({ message: 'Subject IDs are required for individual billing' });
//       }

//       // Fetch all subjects to get their fees
//       const subjects = await Subject.findAll({
//         where: { id: subjectIdsToUse }
//       });

//       if (subjects.length === 0) {
//         return res.status(404).json({ message: 'No subjects found' });
//       }

//       // Build subject-wise breakdown with accumulated payments
//       const breakdown = subjects.map(subject => {
//         const newSubjectPayment = subjectPayments.find(p => p.subjectId === subject.id) || {};
//         const fee = parseFloat(subject.fees) || 0;
//         const newPaymentAmount = parseFloat(newSubjectPayment.amountPaid) || 0;

//         // Find existing paid amount for this subject from breakdown
//         const existingBreakdown = billing.subjectWiseBreakdown || [];
//         const existingPaid = existingBreakdown.find(b => b.subjectId === subject.id)?.paid || 0;

//         // Accumulate payments
//         const totalPaid = parseFloat((existingPaid + newPaymentAmount).toFixed(2));
//         let subBalance = fee - totalPaid;
//         if (subBalance < 0) {
//           subBalance = 0;
//         }

//         return {
//           subjectId: subject.id,
//           subjectName: subject.name,
//           fee: fee,
//           paid: totalPaid,
//           balance: subBalance
//         };
//       });

//       // Calculate totals
//       const totalPackageCost = breakdown.reduce((sum, b) => sum + b.fee, 0);
//       const totalAmountPaidSum = breakdown.reduce((sum, b) => sum + b.paid, 0);
//       const costAfterDiscount = parseFloat(totalPackageCost) - parseFloat(finalDiscount);

//       // GST calculation - using the fixed formula for inclusive pricing
//       const gstAmount = costAfterDiscount > 0 ? 
//         parseFloat((costAfterDiscount * (parseFloat(finalGst) / (100 + parseFloat(finalGst)))).toFixed(2)) : 0;
//       const totalCost = costAfterDiscount;

//       let balance = parseFloat((totalCost - totalAmountPaidSum).toFixed(2));
//       if (balance < 0) {
//         balance = 0;
//       }

//       await billing.update({
//         packageCost: parseFloat(totalPackageCost.toFixed(2)),
//         amountPaid: parseFloat(totalAmountPaidSum.toFixed(2)),
//         discount: finalDiscount,
//         gst: finalGst,
//         gstAmount: gstAmount,
//         balance: balance,
//         packageType: 'individual',
//         subjectIds: subjectIdsToUse,
//         subjectWiseBreakdown: breakdown,
//       });

//       return res.status(200).json({
//         message: 'Billing updated successfully',
//         billing: await Billing.findByPk(id),
//       });
//     }

//     return res.status(400).json({ message: 'Invalid packageType in billing record' });

//   } catch (error) {
//     console.error('Billing Update Error:', error);
//     res.status(500).json({ 
//       message: 'Server error',
//       error: error.message 
//     });
//   }
// };
exports.updateBilling = async (req, res) => {
  try {
    const billing = await Billing.findByPk(req.params.id);

    if (!billing) {
      return res.status(404).json({ message: 'Billing not found' });
    }

    const {
      packageCost,
      amountPaid,
      discount,
      gst,
      gstAmount,
      packageType,
      subjectIds,
      subjectWiseBreakdown,
    } = req.body;

    if (
      packageCost === undefined &&
      amountPaid === undefined &&
      discount === undefined &&
      gst === undefined &&
      gstAmount === undefined &&
      packageType === undefined &&
      subjectIds === undefined &&
      subjectWiseBreakdown === undefined
    ) {
      return res.status(400).json({
        message: 'At least one field (packageCost, amountPaid, discount) is required to update billing',
      });
    }

    const enquiry = await Enquiry.findByPk(billing.enquiryId);
    const isUnpaidIntern = Boolean(enquiry?.isUnpaidIntern);

    if (packageType !== undefined) billing.packageType = packageType;
    if (subjectIds !== undefined) billing.subjectIds = subjectIds;
    if (subjectWiseBreakdown !== undefined) billing.subjectWiseBreakdown = subjectWiseBreakdown;

    if (isUnpaidIntern) {
      billing.packageCost = 0;
      billing.amountPaid = 0;
      billing.discount = 0;
      billing.gst = 0;
      billing.gstAmount = 0;
      billing.balance = 0;
    } else {
      billing.packageCost = packageCost !== undefined ? packageCost : billing.packageCost;
      billing.amountPaid = amountPaid !== undefined ? amountPaid : billing.amountPaid;
      billing.discount = discount !== undefined ? discount : billing.discount;
      if (gst !== undefined) billing.gst = gst;
      if (gstAmount !== undefined) billing.gstAmount = gstAmount;
      billing.balance = Math.max(
        0,
        parseFloat((Number(billing.packageCost) - Number(billing.discount || 0) - Number(billing.amountPaid || 0)).toFixed(2))
      );
    }

    billing.invoiceNumber = billing.invoiceNumber || formatInvoiceNumber(billing.id, billing.createdAt || new Date());

    await billing.save();

    res.json({
      message: 'Billing updated successfully',
      billing,
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Server error' });
  }
};

/**
 * DELETE Billing (ADMIN ONLY)
 */
exports.deleteBilling = async (req, res) => {
  try {
    const billing = await Billing.findByPk(req.params.id);

    if (!billing) {
      return res.status(404).json({
        message: 'Billing not found',
      });
    }

    await billing.destroy();

    res.json({
      message: 'Billing deleted successfully',
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Server error' });
  }
};

/**
 * GET Payment History by Billing ID
 * GET /api/billing/:id/payment-history
 */
exports.getPaymentHistoryByBillingId = async (req, res) => {
  try {
    const { id } = req.params;

    const billing = await Billing.findByPk(id);
    if (!billing) {
      return res.status(404).json({ message: 'Billing not found' });
    }

    const history = await BillingPaymentHistory.findAll({
      where: { billingId: id },
      order: [['createdAt', 'ASC']],
    });

    // Calculate balance at time and cumulative paid for each payment
    const totalCost = parseFloat(billing.packageCost) - parseFloat(billing.discount || 0);
    let remainingBalance = totalCost;
    let cumulativePaid = 0;

    const enhancedHistory = history.map(payment => {
      const paymentAmount = parseFloat(payment.amountPaid);

      const balanceAtTime = parseFloat(remainingBalance.toFixed(2));
      remainingBalance = parseFloat((remainingBalance - paymentAmount).toFixed(2));

      cumulativePaid = parseFloat((cumulativePaid + paymentAmount).toFixed(2));

      return {
        id: payment.id,
        billingId: payment.billingId,
        invoiceNumber: payment.invoiceNumber || formatInvoiceNumber(payment.id, payment.createdAt),
        amountPaid: paymentAmount,
        paymentMode: payment.paymentMode,
        transaction_id: payment.transaction_id,
        denomination: payment.denomination,
        posReceiptUrl: payment.posReceiptUrl,
        balanceAtTime,
        balanceAfterPayment: remainingBalance,
        totalPaidSoFar: cumulativePaid,
        createdAt: payment.createdAt,
        updatedAt: payment.updatedAt,
      };
    });

    return res.status(200).json({
      billingId: parseInt(id),
      invoiceNumber: billing.invoiceNumber,
      totalCost: totalCost,
      currentBalance: parseFloat(billing.balance),
      paymentHistory: enhancedHistory,
    });
  } catch (error) {
    console.error('Get Payment History Error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

/**
 * SAVE Payment History Record
 * POST /api/billings/:id/payment-history
 */
exports.savePaymentHistoryByBillingId = async (req, res) => {
  try {
    const { id } = req.params;
    const {
      amountPaid,
      paymentMode,
      transaction_id,
      denomination,
      posReceiptUrl,
    } = req.body;

    // Validate billing exists
    const billing = await Billing.findByPk(id);
    if (!billing) {
      return res.status(404).json({ message: 'Billing not found' });
    }

    // Validate amountPaid is provided and is a valid number
    if (amountPaid === undefined || amountPaid === null) {
      return res.status(400).json({ message: 'amountPaid is required' });
    }

    const paymentAmount = parseFloat(amountPaid);
    if (isNaN(paymentAmount) || paymentAmount <= 0) {
      return res.status(400).json({ message: 'amountPaid must be a positive number' });
    }

    const paymentPayload = {
      billingId: id,
      amountPaid: paymentAmount,
      paymentMode: paymentMode || null,
      transaction_id: transaction_id || null,
      denomination: denomination || null,
      posReceiptUrl: posReceiptUrl || null,
    };

    const latestPayment = await BillingPaymentHistory.findOne({
      where: { billingId: id },
      order: [['createdAt', 'DESC']],
    });

    if (isSameImmediatePayment(latestPayment, paymentPayload)) {
      return res.status(200).json({
        message: 'Payment already recorded successfully',
        paymentHistory: latestPayment,
        billing: {
          id: billing.id,
          enquiryId: billing.enquiryId,
          invoiceNumber: billing.invoiceNumber,
          packageCost: billing.packageCost,
          amountPaid: billing.amountPaid,
          balance: billing.balance,
        },
      });
    }

    // Create payment history record
    const paymentHistory = await BillingPaymentHistory.create(paymentPayload);

    // Recalculate billing balance based on all payment histories
    const allPayments = await BillingPaymentHistory.findAll({ where: { billingId: id } });
    const newAmountPaid = allPayments.reduce((sum, p) => sum + parseFloat(p.amountPaid), 0);
    const newBalance = parseFloat((parseFloat(billing.packageCost) - parseFloat(billing.discount || 0) - newAmountPaid).toFixed(2));

    await billing.update({
      amountPaid: parseFloat(newAmountPaid.toFixed(2)),
      balance: newBalance,
    });

    return res.status(201).json({
      message: 'Payment recorded successfully',
      paymentHistory,
      billing: {
        id: billing.id,
        enquiryId: billing.enquiryId,
        invoiceNumber: billing.invoiceNumber,
        packageCost: billing.packageCost,
        amountPaid: newAmountPaid,
        balance: newBalance,
      },
    });
  } catch (error) {
    console.error('Save Payment History Error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

/**
 * Upload POS receipt
 */
exports.uploadReceipt = async (req, res) => {
  const form = new Formidable({ multiples: false, maxFileSize: 50 * 1024 * 1024, keepExtensions: true });

  try {
    const [fields, files] = await form.parse(req);
    const uploadedFile = files.posReceipt ? files.posReceipt[0] : null;

    if (!uploadedFile) {
      return res.status(400).json({ success: false, message: 'POS Receipt file is required' });
    }

    const fileBuffer = await fs.readFile(uploadedFile.filepath);
    const uniqueName = `pos-receipt-${Date.now()}`;

    let posReceiptUrl = null;
    try {
      const uploadResult = await uploadImage(fileBuffer, uniqueName);
      posReceiptUrl = uploadResult.secure_url;
    } catch (uploadError) {
      console.error('Cloudinary upload error:', uploadError);
      return res.status(400).json({ message: 'Failed to upload receipt', error: uploadError.message });
    } finally {
      await fs.unlink(uploadedFile.filepath).catch(() => {});
    }

    res.status(200).json({ success: true, url: posReceiptUrl });
  } catch (error) {
    console.error('Error uploading receipt:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};


