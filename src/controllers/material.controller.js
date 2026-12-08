const db = require('../models');
const Material = db.Material;
const Batch = db.Batch;
const Subject = db.Subject;
const User = db.User;
const { Formidable } = require('formidable');
const fs = require('fs').promises;
const path = require('path');
const { uploadImage, uploadDocument } = require('../utils/cloudinary');
const { notifyBatchStudents } = require('../utils/notify');

// Create Material by Instructor for their associated batch (recordings, slides/notes, code/files)
exports.createInstructorMaterial = async (req, res) => {
  try {
    let fields = {};
    let files = {};
    const contentType = req.headers['content-type'] || '';

    if (contentType.includes('multipart/form-data')) {
      const form = new Formidable({ multiples: false, maxFileSize: 50 * 1024 * 1024, keepExtensions: true });
      [fields, files] = await form.parse(req);
    } else {
      fields = req.body || {};
    }

    const pick = (v) => (Array.isArray(v) ? v[0] : v);
    const batchId = pick(fields.batchId) || pick(fields.courseId) || null;
    let title = pick(fields.title) || null;
    const description = pick(fields.description) || null;
    const rawCategory = String(pick(fields.category) || pick(fields.materialType) || 'slides').toLowerCase();
    const category = ['recordings', 'slides', 'code'].includes(rawCategory)
      ? rawCategory
      : rawCategory.includes('record') || rawCategory.includes('video')
      ? 'recordings'
      : rawCategory.includes('code') || rawCategory.includes('file')
      ? 'code'
      : 'slides';
    const externalUrl = pick(fields.documentUrl) || pick(fields.url) || null;
    const instructorId = req.user.userId || req.user.id;
    const userRole = String(req.user.role || '').toUpperCase();

    if (!batchId) {
      return res.status(400).json({
        success: false,
        message: 'batchId (or courseId) is required',
      });
    }

    const uploadedFile = files.file
      ? (Array.isArray(files.file) ? files.file[0] : files.file)
      : (files.document ? (Array.isArray(files.document) ? files.document[0] : files.document) : null);

    if (!uploadedFile && !externalUrl) {
      return res.status(400).json({
        success: false,
        message: 'A file upload or documentUrl link is required',
      });
    }

    // Get batch and verify instructor is assigned to it (or admin/counsellor)
    const batch = await Batch.findByPk(batchId, {
      include: [
        {
          model: Subject,
          attributes: ['id', 'name', 'code'],
          as: 'subject',
        },
      ],
    });

    if (!batch) {
      return res.status(404).json({ success: false, message: 'Batch not found' });
    }

    if (userRole === 'INSTRUCTOR' && Number(batch.instructorId) !== Number(instructorId)) {
      return res.status(403).json({
        success: false,
        message: 'Access denied. You are not the assigned instructor for this batch.',
      });
    }

    if (!batch.subjectId) {
      return res.status(400).json({
        success: false,
        message: 'This batch has no associated subject. Cannot create material.',
      });
    }

    let documentUrl = externalUrl ? String(externalUrl).trim() : null;
    let documentName = pick(fields.documentName) || title || null;

    if (uploadedFile) {
      const file = uploadedFile;
      const fileBuffer = await fs.readFile(file.filepath);
      const ext = path.extname(file.originalFilename || file.newFilename || '');
      const uniqueName = `material-${batchId}-${Date.now()}${ext}`;

      if (!title) {
        title = file.originalFilename || file.newFilename || 'Untitled Material';
      }

      try {
        const uploadResult = await uploadDocument(fileBuffer, uniqueName);
        documentUrl = uploadResult.secure_url;
        documentName = file.originalFilename || file.newFilename;
      } catch (uploadError) {
        console.error('Cloudinary upload error:', uploadError);
        return res.status(400).json({
          message: 'Failed to upload material document',
          error: uploadError.message,
        });
      } finally {
        await fs.unlink(file.filepath).catch(() => { });
      }
    }

    if (!title) {
      title = documentName || 'Study Material';
    }

    const material = await Material.create({
      title,
      description: description || null,
      category,
      batchId: batch.id,
      subjectId: batch.subjectId,
      instructorId,
      documentUrl: documentUrl || '',
      documentName: documentName || title,
      uploadedOn: new Date(),
    });

    const catLabel = category === 'recordings' ? 'Recording' : category === 'code' ? 'Code & Files' : 'Slides & Notes';
    await notifyBatchStudents({
      batchId: batch.id,
      actorType: 'user',
      actorId: instructorId,
      actorName: req.user?.name || 'Trainer',
      type: 'material_uploaded',
      title: `New ${catLabel}: ${material.title}`,
      message: `${req.user?.name || 'Your trainer'} uploaded "${material.title}" under ${catLabel} in ${batch.name || batch.code}.`,
      metadata: { batchId: batch.id, batchCode: batch.code, materialId: material.id, category, tab: 'resources' },
    });

    console.log('Instructor material created:', material?.dataValues);

    res.status(201).json({
      success: true,
      message: 'Material created successfully',
      data: material,
    });
  } catch (error) {
    console.error('Error in createInstructorMaterial:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

// Get all materials for the logged-in instructor's associated batch
exports.getInstructorMaterials = async (req, res) => {
  try {
    const instructorId = req.user.userId; // from token
    const { batchId } = req.params; // from URL

    if (!batchId) {
      return res.status(400).json({ success: false, message: 'batchId is required' });
    }

    // Verify the batch exists and belongs to this instructor
    const batch = await Batch.findOne({
      where: { id: parseInt(batchId), instructorId },
      include: [
        {
          model: Subject,
          attributes: ['id', 'name', 'code', 'image'],
          as: 'subject',
        },
      ],
    });

    if (!batch) {
      return res.status(404).json({
        success: false,
        message: 'Batch not found or you are not the assigned instructor for this batch.',
      });
    }

    // Get materials for this batch
    const materials = await Material.findAll({
      where: { batchId: parseInt(batchId) },
      include: [
        {
          model: Batch,
          attributes: ['id', 'name', 'code', 'sessionStartDate', 'sessionTime', 'instructorId', 'subjectId'],
          as: 'batch',
        },
        {
          model: Subject,
          attributes: ['id', 'name', 'code', 'image'],
          as: 'subject',
        },
        {
          model: User,
          attributes: ['id', 'name', 'email'],
          foreignKey: 'instructorId',
          as: 'instructor',
        },
      ],
      order: [['uploadedOn', 'DESC']],
    });

    res.status(200).json({
      success: true,
      message: 'Instructor materials retrieved successfully',
      total: materials.length,
      batchName: batch.name,
      batchCode: batch.code,
      subject: batch.subject,
      data: materials,
    });
  } catch (error) {
    console.error('Error in getInstructorMaterials:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

// Update Material
exports.updateInstructorMaterial = async (req, res) => {
  const form = new Formidable({ multiples: false, maxFileSize: 50 * 1024 * 1024, keepExtensions: true });

  try {
    const { id } = req.params;
    const instructorId = req.user.userId;

    const [fields, files] = await form.parse(req);
    // Handle array values from formidable
    const title = fields.title ? fields.title[0] : null;
    const description = fields.description ? fields.description[0] : null;

    const material = await Material.findOne({
      where: { id, instructorId },
    });

    if (!material) {
      return res.status(404).json({
        success: false,
        message: 'Material not found or you are not authorized to update it',
      });
    }

    // Update basic fields
    if (title) material.title = title;
    if (description !== undefined) material.description = description;

    // Handle file update if provided
    const uploadedFile = files.file ? files.file[0] : (files.document ? files.document[0] : null);

    if (uploadedFile) {
      const fileBuffer = await fs.readFile(uploadedFile.filepath);
      const ext = path.extname(uploadedFile.originalFilename || uploadedFile.newFilename || '');
      const uniqueName = `material-${material.batchId}-${Date.now()}${ext}`;

      try {
        const uploadResult = await uploadDocument(fileBuffer, uniqueName);

        // Note: Old file deletion is skipped as we don't store public_id explicitly
        // and deriving it reliably without storage is risky.

        material.documentUrl = uploadResult.secure_url;
        material.documentName = uploadedFile.originalFilename || uploadedFile.newFilename;
      } catch (uploadError) {
        console.error('Cloudinary upload error:', uploadError);
        return res.status(400).json({
          message: 'Failed to upload new material document',
          error: uploadError.message,
        });
      } finally {
        await fs.unlink(uploadedFile.filepath).catch(() => { });
      }
    }

    await material.save();

    res.status(200).json({
      success: true,
      message: 'Material updated successfully',
      data: material,
    });

  } catch (error) {
    console.error('Error in updateInstructorMaterial:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

// Delete Material
exports.deleteInstructorMaterial = async (req, res) => {
  try {
    const { id } = req.params;
    const instructorId = req.user.userId;

    const material = await Material.findOne({
      where: { id, instructorId },
    });

    if (!material) {
      return res.status(404).json({
        success: false,
        message: 'Material not found or you are not authorized to delete it',
      });
    }

    await material.destroy();

    res.status(200).json({
      success: true,
      message: 'Material deleted successfully',
    });

  } catch (error) {
    console.error('Error in deleteInstructorMaterial:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};
