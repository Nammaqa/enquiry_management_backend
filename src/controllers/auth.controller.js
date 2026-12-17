const { User, OTP, Enquiry } = require('../models');
const { Op } = require('sequelize');
const { comparePassword } = require('../utils/password');
const { signToken } = require('../config/jwt');
const { setAuthCookie } = require('../utils/authCookie');

const normalizePhoneNumber = (phoneNumber) => {
  if (!phoneNumber) return null;
  return String(phoneNumber).replace(/\D/g, '');
};

const buildLoginResponse = (user, token) => ({
  message: 'Login successful',
  token,
  user: {
    id: user.id,
    name: user.name,
    email: user.email,
    phone_number: user.phone_number,
    role: user.role,
  },
  name: user.name,
  email: user.email,
  phone_number: user.phone_number,
  role: user.role,
});

exports.sendLoginOTP = async (req, res) => {
  try {
    const { phone_number } = req.body;
    const normalizedPhone = normalizePhoneNumber(phone_number);

    if (!normalizedPhone) {
      return res.status(400).json({ message: 'Phone number is required' });
    }

    const user = await User.findOne({ where: { phone_number: normalizedPhone } });
    if (!user) {
      return res.status(404).json({ message: 'Instructor not found' });
    }

    const otpCode = generateOTP();
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

    await OTP.destroy({ where: { phone_number: normalizedPhone } });
    await OTP.create({
      userId: user.id,
      email: user.email,
      phone_number: normalizedPhone,
      otp_code: otpCode,
      is_verified: false,
      expires_at: expiresAt,
    });

    const smsResponse = await sendOTPViaSMS(normalizedPhone, otpCode);
    if (!smsResponse.success) {
      return res.status(500).json({
        message: 'Failed to send OTP',
        error: smsResponse.error,
      });
    }

    return res.status(200).json({
      message: 'OTP sent successfully to your phone',
      data: { phone_number: normalizedPhone },
      expiresIn: '10 minutes',
      next: 'Use the OTP with phone_number to login',
    });
  } catch (error) {
    console.error('Send instructor login OTP error:', error.message);
    return res.status(500).json({ message: 'Server error', error: error.message });
  }
};

exports.resendLoginOTP = async (req, res) => {
  return exports.sendLoginOTP(req, res);
};

exports.login = async (req, res) => {
  try {
    const { email, password, phone_number, phone, username } = req.body;
    const rawIdentifier = (email || phone_number || phone || username || '').trim();

    if (!rawIdentifier || !password) {
      return res.status(400).json({ message: 'Email/Phone and password are required' });
    }

    const normalizedEmail = rawIdentifier.toLowerCase();
    const cleanPhone = normalizePhoneNumber(phone_number || phone || rawIdentifier);

    // Build conditions for User table
    const userOr = [{ email: { [Op.iLike]: normalizedEmail } }];
    if (cleanPhone && cleanPhone.length >= 7) {
      userOr.push({ phone_number: cleanPhone });
    }

    let user = await User.findOne({
      where: { [Op.or]: userOr },
    });

    if (!user) {
      // Also check Enquiry table for global users / students
      const enquiryOr = [
        { email: { [Op.iLike]: normalizedEmail } },
        { username: { [Op.iLike]: rawIdentifier } },
      ];
      if (cleanPhone && cleanPhone.length >= 7) {
        enquiryOr.push({ phone: cleanPhone });
      }

      const enquiry = await Enquiry.findOne({
        where: { [Op.or]: enquiryOr },
      });

      if (enquiry) {
        if (!enquiry.password) {
          return res.status(401).json({
            message: 'No password is set for this account. Please complete signup or contact admin.',
          });
        }
        user = {
          id: enquiry.id,
          name: enquiry.name,
          email: enquiry.email,
          phone_number: enquiry.phone,
          password: enquiry.password,
          role: 'student',
        };
      }
    }

    if (!user) {
      return res.status(401).json({ message: 'Invalid credentials' });
    }

    const isValid = await comparePassword(password, user.password);
    if (!isValid) {
      return res.status(401).json({ message: 'Invalid credentials' });
    }

    const token = await signToken({
      userId: user.id,
      name: user.name,
      email: user.email,
      phone_number: user.phone_number,
      role: user.role,
    });

    setAuthCookie(res, token);
    return res.json(buildLoginResponse(user, token));
  } catch (error) {
    console.error('Login error:', error);
    return res.status(500).json({ message: 'Server error', error: error.message });
  }
};

exports.validateToken = async (req, res) => {
  try {
    const user = req.user;

    if (!user) {
      return res.status(401).json({ message: 'Invalid token' });
    }

    return res.status(200).json({
      message: 'Token is valid',
      userId: user.userId,
      name: user.name,
      email: user.email,
      role: user.role,
    });
  } catch (error) {
    res.status(401).json({ message: 'Invalid token' });
  }
};
