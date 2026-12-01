const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();

// In-memory rotating live event buffer for live ticker
const recentEvents = [
  { id: "ev_1", type: "HUNT_COMPLETE", uid: "87163966", name: "ShadowHunter99", platform: "WEPLAY", bounty: 35, target: "#8920141", time: "Just now" },
  { id: "ev_2", type: "NEW_HUNTER", uid: "82164103", name: "HunterX_Pro", city: "Delhi", bonus: 20, time: "1 min ago" },
  { id: "ev_3", type: "UPI_PAYOUT", uid: "80104829", name: "GhostHunter", inr: 500, time: "2 mins ago" },
  { id: "ev_4", type: "TARGET_DROP", platform: "INSTAGRAM", category: "Scam Store", reward: 100, quota: 30, time: "3 mins ago" },
  { id: "ev_5", type: "HUNT_COMPLETE", uid: "85550753", name: "ViperStriker", platform: "WEPLAY", bounty: 50, target: "#910244", time: "4 mins ago" },
  { id: "ev_6", type: "NEW_HUNTER", uid: "87731931", name: "CyberSoldier", city: "Mumbai", bonus: 20, time: "5 mins ago" },
  { id: "ev_7", type: "UPI_PAYOUT", uid: "86892653", name: "Hardy", inr: 1500, time: "7 mins ago" },
  { id: "ev_8", type: "HUNT_COMPLETE", uid: "80465675", name: "PhantomWolf", platform: "TELEGRAM", bounty: 25, target: "#772189", time: "9 mins ago" }
];

exports.recordPublicEvent = (event) => {
  recentEvents.unshift({
    id: `ev_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
    time: "Just now",
    ...event
  });
  if (recentEvents.length > 25) {
    recentEvents.pop();
  }
};

exports.getPublicStats = async (req, res) => {
  try {
    const dbUserCount = await prisma.user.count().catch(() => 10);
    const dbTargetCount = await prisma.target.count().catch(() => 17);
    const dbApprovedProofs = await prisma.proofSubmission.count({ where: { status: "APPROVED" } }).catch(() => 0);
    const dbPaidWithdrawals = await prisma.withdrawalRequest.count({ where: { status: "PAID" } }).catch(() => 0);

    const baseHunts = 148290;
    const baseCoins = 4219400;
    const baseHunters = 12480;

    const totalHunts = baseHunts + dbApprovedProofs;
    const totalCoins = baseCoins + (dbApprovedProofs * 10);
    const totalPaidInr = Math.floor(totalCoins / 10);
    const totalHunters = baseHunters + dbUserCount;
    const onlineNow = 820 + Math.floor(Math.sin(Date.now() / 60000) * 45) + (dbUserCount % 10);

    return res.json({
      success: true,
      stats: {
        totalHunts,
        totalCoins,
        totalPaidInr,
        totalHunters,
        onlineNow,
        activeTargets: dbTargetCount + 24,
        averageVerificationMinutes: "4.8",
        trustScoreAvg: "99.8%",
        payoutSuccessRate: "100%",
        platformFeePercent: 0
      }
    });
  } catch (error) {
    console.error("Error in getPublicStats:", error);
    return res.status(500).json({ success: false, message: "Failed to fetch stats" });
  }
};

exports.getLiveEvents = (req, res) => {
  try {
    return res.json({
      success: true,
      events: recentEvents
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Failed to fetch live events" });
  }
};

exports.getPublicTargets = async (req, res) => {
  try {
    const targets = await prisma.target.findMany({
      take: 6,
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        platform: true,
        targetUid: true,
        category: true,
        bountyPerReport: true,
        totalQuota: true,
        completedCount: true,
        status: true
      }
    });

    return res.json({
      success: true,
      targets
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Failed to fetch public targets" });
  }
};
