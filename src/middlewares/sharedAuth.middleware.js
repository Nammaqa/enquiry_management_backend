const { verifyToken } = require('../config/jwt');
const { extractRequestToken } = require('../utils/authCookie');

/**
 * Middleware to allow either regular Users or Enquiry Students.
 * It checks the Authorization header or auth cookie for a valid token and verifies if it
 * belongs to either a system User or an Enquiry Student.
 */
const sharedAuth = async (req, res, next) => {
  try {
    const token = extractRequestToken(req);
    if (!token) {
      return res.status(401).json({ message: 'No token provided' });
    }

    const payload = await verifyToken(token);

    if (payload.enquiryId) {
      // It's an Enquiry Student
      req.enquiry = payload;
      req.isEnquiryStudent = true;
    } else if (payload.role) {
      // It's a system User (Admin, Instructor, etc.)
      req.user = payload;
      req.isEnquiryStudent = false;
    } else {
      return res.status(401).json({ message: 'Invalid token: Unknown user type' });
    }

    next();
  } catch (error) {
    console.error('Shared auth error:', error);
    return res.status(401).json({ message: 'Invalid or expired token' });
  }
};

module.exports = sharedAuth;
