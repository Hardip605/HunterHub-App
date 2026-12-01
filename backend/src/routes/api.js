const express = require("express");
const multer = require("multer");
const path = require("path");

const { authMiddleware, requireRole } = require("../middlewares/authMiddleware");
const authController = require("../controllers/authController");
const targetController = require("../controllers/targetController");
const proofController = require("../controllers/proofController");
const clanController = require("../controllers/clanController");
const walletController = require("../controllers/walletController");
const economyController = require("../controllers/economyController");
const leaderboardController = require("../controllers/leaderboardController");
const messageController = require("../controllers/messageController");
const paymentController = require("../controllers/paymentController");
const publicController = require("../controllers/publicController");

const router = express.Router();

// Configure Multer for screenshot proof uploads
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, path.join(__dirname, "../../uploads"));
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname);
    cb(null, `proof_${Date.now()}_${Math.round(Math.random() * 1e9)}${ext}`);
  }
});
const ALLOWED_IMAGE_EXT = new Set([".png", ".jpg", ".jpeg", ".webp"]);
const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase();
    const mimeOk = file.mimetype && file.mimetype.startsWith("image/") && file.mimetype !== "image/svg+xml";
    if (!ALLOWED_IMAGE_EXT.has(ext) || !mimeOk) {
      return cb(new Error("Only PNG, JPG, JPEG, or WEBP screenshots are allowed."));
    }
    cb(null, true);
  }
}); // 10MB limit & strict image filter

// --- AUTH & PROFILE ---
router.post("/auth/register", authController.register);
router.post("/auth/login", authController.login);
router.post("/auth/social-login", authController.socialLogin);
router.post("/auth/send-social-otp", authController.sendSocialOtp);
router.post("/auth/verify-social-otp", authController.verifySocialOtp);
router.get("/auth/profile", authMiddleware, authController.getProfile);
router.put("/auth/profile", authMiddleware, authController.updateProfile);
router.get("/user/referral-stats", authMiddleware, authController.getReferralStats);
router.post("/user/daily-claim", authMiddleware, authController.claimDailyTrustBonus);
router.put("/users/:uid/role", authMiddleware, requireRole("OWNER"), authController.updateUserRole);
router.get("/users/staff", authMiddleware, requireRole("MODERATOR", "ADMIN", "OWNER"), authController.listStaffMembers);
router.get("/users/all", authMiddleware, requireRole("MODERATOR", "ADMIN", "OWNER"), authController.listAllUsers);
router.get("/admin/analytics", authMiddleware, requireRole("MODERATOR", "ADMIN", "OWNER"), authController.getPlatformAnalytics);

// --- TRUST SCORE SYSTEM & STATUS ---
router.get("/user/trust-status", authMiddleware, async (req, res) => {
  try {
    const { PrismaClient } = require("@prisma/client");
    const prisma = new PrismaClient();
    const user = await prisma.user.findUnique({
      where: { id: req.user.id },
      select: { trustScore: true, displayName: true, uid: true, role: true }
    });
    const score = user?.trustScore !== undefined && user?.trustScore !== null ? user.trustScore : 70;
    
    // Check if daily bonus was already claimed today
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const todayClaim = await prisma.coinTransaction.findFirst({
      where: {
        userId: req.user.id,
        category: "DAILY_TRUST_BONUS",
        createdAt: { gte: startOfToday }
      }
    });
    const hasClaimedDailyToday = Boolean(todayClaim);

    let tier = "STANDARD";
    let tierName = "⚡ Standard Hunter (70-94%)";
    let tierColor = "text-blue-700 bg-blue-50 border-blue-200";
    let cashoutStatus = "STANDARD";
    let cashoutDescription = "Normal 3% Fee (2-4 Hr Review Queue) • Reach 95%+ for 0% Fee";
    let cashoutFeePercent = 3;
    let highBountyAccess = true;
    let canClaimDaily = false;
    
    if (score >= 95) {
      tier = "ELITE";
      tierName = "👑 Elite Guardian (95-100%)";
      tierColor = "text-amber-800 bg-amber-50 border-amber-300";
      cashoutStatus = "INSTANT_VIP_0_FEE";
      cashoutDescription = "⚡ 0% Cashout Fee + Instant VIP Express Queue Active";
      cashoutFeePercent = 0;
      highBountyAccess = true;
      canClaimDaily = !hasClaimedDailyToday;
    } else if (score >= 70) {
      tier = "STANDARD";
      tierName = "⚡ Standard Hunter (70-94%)";
      tierColor = "text-blue-700 bg-blue-50 border-blue-200";
      cashoutStatus = "STANDARD";
      cashoutDescription = "Normal 3% Platform Fee • Reach 95%+ for 0% Fee & Daily Bonus";
      cashoutFeePercent = 3;
      highBountyAccess = true;
      canClaimDaily = false;
    } else if (score >= 50) {
      tier = "PROBATION";
      tierName = "⚠️ Probationary Hunter (50-69%)";
      tierColor = "text-amber-700 bg-amber-50 border-amber-300";
      cashoutStatus = "MANUAL_AUDIT";
      cashoutDescription = "5% Fee + Manual Staff Audit Required";
      cashoutFeePercent = 5;
      highBountyAccess = false;
      canClaimDaily = false;
    } else {
      tier = "SUSPENDED";
      tierName = "🚫 Critical Suspended (< 50%)";
      tierColor = "text-rose-700 bg-rose-50 border-rose-300";
      cashoutStatus = "FROZEN";
      cashoutDescription = "UPI Cashouts Frozen until 50%+ restored via Official Tasks";
      cashoutFeePercent = 5;
      highBountyAccess = false;
      canClaimDaily = false;
    }

    return res.json({
      score,
      tier,
      tierName,
      tierColor,
      cashoutStatus,
      cashoutDescription,
      cashoutFeePercent,
      highBountyAccess,
      hasClaimedDailyToday,
      canClaimDaily,
      rules: [
        { action: "🛡️ Official Safety Task Completed", change: "+5% Trust Score", type: "positive" },
        { action: "🎯 Verified Regular Report Approved", change: "+1% Trust Score", type: "positive" },
        { action: "❌ Invalid / Blurry Proof Rejected", change: "-5% Trust Score", type: "negative" },
        { action: "🚫 Fake Proof / Spam Violation", change: "-10% Trust Score", type: "negative" }
      ],
      benefits: [
        { title: "⚡ 0% Cashout Fee + Instant VIP Payout", active: score >= 95, desc: "Normal 3% fee waived to 0% + 15-min fast-track UPI processing" },
        { title: "🎁 Daily +2 Coins Bonus Claim", active: score >= 95, desc: "Free +2 Non-Withdrawable coins daily streak bonus (95%+ only)" },
        { title: "🎯 High Bounty Raids Early Access", active: score >= 95, desc: "Priority 5-min early access window for high-reward (+20 to +30 🪙) targets" },
        { title: "👑 Golden Guardian Shield Badge", active: score >= 95, desc: "Golden verified shield badge & glow on profile, chats & leaderboards" },
        { title: "🚀 Unlimited Campaigns & Reports", active: true, desc: "Deploy campaigns and report bounties with zero daily volume caps" }
      ]
    });
  } catch (err) {
    return res.status(500).json({ error: "Failed to fetch trust status" });
  }
});

// --- TARGETS (CAMPAIGNS) ---
router.post("/targets", authMiddleware, targetController.createTarget);
router.get("/targets", targetController.getActiveTargets);
router.get("/targets/my-campaigns", authMiddleware, targetController.getMyTargetsHistory);
router.get("/targets/history/:targetUid", targetController.getTargetReportHistory);
router.get("/targets/:id", targetController.getTargetDetails);
router.put("/targets/:id/approve", authMiddleware, requireRole("MODERATOR", "ADMIN", "OWNER"), targetController.approveTarget);

// --- PROOF SUBMISSION & STAFF DESK ---
router.post("/proofs", authMiddleware, upload.single("screenshot"), proofController.submitProof);
router.get("/proofs/next-review", authMiddleware, requireRole("MODERATOR", "ADMIN", "OWNER"), proofController.getNextPendingProofForReview);
router.put("/proofs/:id/approve", authMiddleware, requireRole("MODERATOR", "ADMIN", "OWNER"), proofController.approveProof);
router.put("/proofs/:id/reject", authMiddleware, requireRole("MODERATOR", "ADMIN", "OWNER"), proofController.rejectProof);
router.put("/proofs/:id/overrule", authMiddleware, requireRole("OWNER"), proofController.ownerOverrule);

// --- CLANS ---
router.post("/clans", authMiddleware, clanController.createClan);
router.get("/clans/my-clan", authMiddleware, clanController.getMyClan);
router.get("/clans/war/rankings", clanController.getClanWarLeaderboard);
router.get("/clans/:id", clanController.getClanDetails);
router.post("/clans/:clanId/messages", authMiddleware, clanController.sendClanMessage);
router.put("/clans/promote", authMiddleware, clanController.promoteMember);

// --- DIRECT MESSAGES (DMs) ---
router.get("/messages", authMiddleware, messageController.getConversations);
router.get("/messages/:partnerId", authMiddleware, messageController.getThread);
router.post("/messages", authMiddleware, messageController.sendMessage);

// --- WALLET & CASHOUT ---
router.get("/wallet/balance", authMiddleware, walletController.getBalance);
router.post("/wallet/withdraw", authMiddleware, walletController.requestWithdrawal);
router.get("/wallet/withdrawals", authMiddleware, walletController.listWithdrawals);
router.get("/wallet/transactions", authMiddleware, walletController.getTransactionHistory);
router.put("/wallet/withdrawals/:id/process", authMiddleware, requireRole("ADMIN", "OWNER"), walletController.processWithdrawal);
router.post("/wallet/adjust-coins", authMiddleware, requireRole("OWNER"), walletController.adjustCoinsByOwner);

// --- SUPREME OWNER ECONOMY ENGINE (OWNER ONLY) ---
router.get("/economy/overview", authMiddleware, requireRole("OWNER"), economyController.getEconomyOverview);
router.put("/economy/settings", authMiddleware, requireRole("OWNER"), economyController.updateEconomySettings);

// --- RAZORPAY MULTI-CURRENCY PAYMENT & COIN TOP-UP ---
router.post("/payment/create-order", authMiddleware, paymentController.createOrder);
router.post("/payment/verify-payment", authMiddleware, paymentController.verifyPayment);

// --- LEADERBOARD ---
router.get("/leaderboard", leaderboardController.getLeaderboard);

// --- PUBLIC PORTAL & REAL-TIME STATS ---
router.get("/public/stats", publicController.getPublicStats);
router.get("/public/events", publicController.getLiveEvents);
router.get("/public/targets", publicController.getPublicTargets);

module.exports = router;
