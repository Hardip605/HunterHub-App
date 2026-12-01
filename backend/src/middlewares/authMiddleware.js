const jwt = require("jsonwebtoken");
const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();

const authMiddleware = async (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({ error: "Access denied. No token provided." });
  }

  const token = authHeader.split(" ")[1];
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET || "hunter_secret_2026");
    const liveUser = await prisma.user.findUnique({
      where: { id: decoded.id },
      select: { id: true, uid: true, role: true, displayName: true }
    });
    if (!liveUser) {
      return res.status(401).json({ error: "Account no longer exists. Please log in again." });
    }
    req.user = { ...decoded, role: liveUser.role || decoded.role };
    next();
  } catch (err) {
    return res.status(401).json({ error: "Invalid or expired token." });
  }
};

const requireRole = (...allowedRoles) => {
  return (req, res, next) => {
    if (!req.user || !allowedRoles.includes(req.user.role)) {
      return res.status(403).json({ error: "Forbidden. Insufficient permissions." });
    }
    next();
  };
};

module.exports = { authMiddleware, requireRole };
