const { verifyToken } = require('../config/jwt');
const { extractRequestToken } = require('../utils/authCookie');

module.exports = async (req, res, next) => {
  try {
    const token = extractRequestToken(req);

    if (!token) return res.status(401).json({ message: 'No token' });

    const payload = await verifyToken(token);
    req.user = payload;

    next();
  } catch (err) {
    res.status(401).json({ message: 'Invalid token' });
  }
};
