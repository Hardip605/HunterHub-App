const { PrismaClient } = require("@prisma/client");
const WalletService = require("../services/walletService");

const prisma = new PrismaClient();
const walletService = new WalletService(prisma);

// Pack price matrix (1 INR = 10 Coins)
// Tiered Pack Price Matrix (50+ Reports & Custom numbers carry Surge pricing)
const PACK_PRICES = {
  "15": { quota: 15, coins: 450, rate: 30 },     // ₹45 (30 coins/rep) - Quick Strike
  "30": { quota: 30, coins: 750, rate: 25 },     // ₹75 (25 coins/rep) - Tactical Raid
  "50": { quota: 50, coins: 1250, rate: 25 },    // ₹125 (25 coins/rep) - Squad Force
  "100": { quota: 100, coins: 3500, rate: 35 }   // ₹350 (35 coins/rep - 50+ High Volume Surge)
};

/**
 * Create a new target campaign
 */
exports.createTarget = async (req, res) => {
  try {
    const {
      platform,
      targetUid,
      targetName,
      targetProfilePic,
      category,
      customNote,
      packType,
      customQuantity,
      bountyPerReport
    } = req.body;

    if (!targetUid || !category) {
      return res.status(400).json({ error: "Target UID and report category are required" });
    }

    const cleanTargetUid = targetUid.trim();

    // ==============================================================
    // ANTI-DUPLICATE TARGET RULE:
    // If a user has already submitted a target campaign for this Target ID,
    // they cannot start a new campaign for the same Target ID until the previous
    // campaign has ended (i.e. status is no longer ACTIVE or completedCount >= totalQuota).
    // ==============================================================
    const userActiveTargets = await prisma.target.findMany({
      where: {
        requesterId: req.user.id,
        status: "ACTIVE"
      }
    });

    const existingActiveCampaign = userActiveTargets.find(t => 
      t.targetUid && t.targetUid.trim().toLowerCase() === cleanTargetUid.toLowerCase()
    );

    if (existingActiveCampaign) {
      if (existingActiveCampaign.completedCount >= existingActiveCampaign.totalQuota) {
        // Auto-heal status to COMPLETED if quota was already reached
        await prisma.target.update({
          where: { id: existingActiveCampaign.id },
          data: { status: "COMPLETED" }
        });
      } else {
        const remaining = existingActiveCampaign.totalQuota - existingActiveCampaign.completedCount;
        return res.status(400).json({
          error: `⚠️ Active Campaign Rule: Is Target ID (${cleanTargetUid}) ke liye aapka campaign abhi LIVE chal raha hai! Pehle wala campaign end hone tak aap is ID par dobara reports nahi kara sakte (${existingActiveCampaign.completedCount}/${existingActiveCampaign.totalQuota} done, ${remaining} baki).`
        });
      }
    }

    const isOwner = req.user.role === "OWNER";
    const isAdmin = req.user.role === "ADMIN";
    const isOfficial = (packType === "OFFICIAL" || req.body.isOfficialTask === true || (category && category.toLowerCase().includes("official"))) && (isOwner || isAdmin);

    let quota = 0;
    let baseCoinCost = 0;

    if (isOfficial) {
      // Official task quota: default to customQuantity, req.body.totalQuota, pack selection, or 50
      quota = parseInt(customQuantity, 10) || parseInt(req.body.totalQuota, 10) || (packType && PACK_PRICES[packType]?.quota) || 50;
      baseCoinCost = 0;
    } else if (packType === "CUSTOM") {
      const qty = parseInt(customQuantity, 10);
      if (!Number.isInteger(qty) || qty < 5 || qty > 5000) {
        return res.status(400).json({ error: "Custom quantity must be between 5 and 5000 reports." });
      }
      quota = qty;
      // 50+ reports carry surge pricing (45 coins/rep) due to massive squad mobilization; 1-50 custom is 38 coins/rep
      const ratePerRep = qty > 50 ? 45 : 38;
      baseCoinCost = qty * ratePerRep;
    } else if (PACK_PRICES[packType]) {
      quota = PACK_PRICES[packType].quota;
      baseCoinCost = PACK_PRICES[packType].coins;
    } else {
      return res.status(400).json({ error: "Invalid pack selection (Choose 15, 30, 50, 100 or CUSTOM)" });
    }

    let bounty = 10;
    let totalCoinCost = baseCoinCost;

    const parsedBounty = bountyPerReport !== undefined && bountyPerReport !== null && bountyPerReport !== ""
      ? parseInt(bountyPerReport, 10)
      : null;

    if (isOfficial) {
      // Official community safety task: Coins are completely OPTIONAL, default is 0 coins (Trust Score only)
      bounty = parsedBounty !== null ? Math.max(0, parsedBounty) : 0;
      totalCoinCost = 0; // Platform Vault Funded
    } else if (isOwner && req.body.isOfficialVaultFunded) {
      bounty = parsedBounty !== null ? Math.max(1, parsedBounty) : 10;
      totalCoinCost = 0; // Platform Vault Funded
    } else {
      // Priority Speed Boost (0% Platform Commission - 100% Boost goes directly to Hunters):
      // Creator pays extra boost per report (+0, +5, +10, +20 🪙).
      let extraBoost = 0;
      if (req.body.extraBoostPerReport !== undefined && req.body.extraBoostPerReport !== null) {
        extraBoost = Math.max(0, parseInt(req.body.extraBoostPerReport, 10) || 0);
      } else if (parsedBounty !== null && parsedBounty > 10) {
        extraBoost = Math.max(0, parsedBounty - 10);
      }

      if (extraBoost > 0) {
        bounty = 10 + extraBoost;
        totalCoinCost = baseCoinCost + (extraBoost * quota);
      } else if (parsedBounty !== null && isOwner) {
        bounty = Math.max(1, parsedBounty);
        const extra = Math.max(0, bounty - 10);
        totalCoinCost = baseCoinCost + (extra * quota);
      } else {
        bounty = 10;
        totalCoinCost = baseCoinCost;
      }
    }

    if (!Number.isInteger(totalCoinCost) || totalCoinCost < 0) {
      return res.status(400).json({ error: "Invalid calculated campaign cost" });
    }

    // Deduct coins if not vault funded
    if (totalCoinCost > 0) {
      await walletService.spendCoins(req.user.id, totalCoinCost, `TARGET_PACK_${packType}_BOOST_${bounty}`);
    }

    // Determine final platform (supports custom manually entered app names)
    const finalPlatform = (platform === "OTHERS" && req.body.customPlatform)
      ? req.body.customPlatform.trim().toUpperCase()
      : (platform ? platform.trim().toUpperCase() : "WEPLAY");

    // Auto-activate targets for authenticated requesters so they go live immediately
    const target = await prisma.target.create({
      data: {
        platform: finalPlatform,
        targetUid: targetUid.trim(),
        targetName: targetName ? targetName.trim() : null,
        targetProfilePic: targetProfilePic || null,
        category: category.trim(),
        customNote: customNote ? customNote.trim() : null,
        packType: packType.toString(),
        totalQuota: quota,
        coinCost: totalCoinCost,
        bountyPerReport: bounty,
        status: "ACTIVE", // Immediately active in live feed
        requesterId: req.user.id
      }
    });

    return res.status(201).json({
      message: "Target campaign created and published to live feed!",
      target
    });
  } catch (err) {
    console.error("Create Target Error:", err);
    return res.status(400).json({ error: err.message || "Failed to create target" });
  }
};

/**
 * List active targets sorted by HIGHEST BOUNTY REWARD FIRST (User Priority Boost)
 */
exports.getActiveTargets = async (req, res) => {
  try {
    const { platform } = req.query;
    const filter = { status: "ACTIVE" };

    if (platform && platform !== "ALL") {
      filter.platform = platform.toUpperCase();
    }

    // Sort by highest reward first! Requesters who pay more appear at the top.
    const targets = await prisma.target.findMany({
      where: filter,
      orderBy: [
        { bountyPerReport: "desc" }, // Highest reward on top
        { createdAt: "desc" }
      ],
      include: {
        requester: {
          select: { displayName: true, uid: true, role: true }
        }
      }
    });

    const enriched = targets.map((t) => {
      const isOfficial = t.packType === "OFFICIAL" || t.category.toLowerCase().includes("official") || (t.bountyPerReport === 0 && ["ADMIN", "OWNER"].includes(t.requester?.role));
      const trustReward = isOfficial ? 5 : 1; // Official tasks guarantee +5% Trust boost; regular tasks give +1%
      return {
        ...t,
        isOfficial,
        trustReward,
        minTrustRequired: 0
      };
    });

    return res.json(enriched);
  } catch (err) {
    return res.status(500).json({ error: "Failed to fetch active targets" });
  }
};

/**
 * Get single target details
 */
exports.getTargetDetails = async (req, res) => {
  try {
    const { id } = req.params;
    const target = await prisma.target.findUnique({
      where: { id },
      include: {
        requester: { select: { displayName: true, uid: true, role: true } }
      }
    });

    if (!target) return res.status(404).json({ error: "Target not found" });

    // Check if the current user has already submitted a proof for this target
    let hasSubmitted = false;
    if (req.user) {
      const existingProof = await prisma.proofSubmission.findFirst({
        where: { targetId: id, hunterId: req.user.id }
      });
      hasSubmitted = !!existingProof;
    }

    const isOfficial = target.packType === "OFFICIAL" || target.category.toLowerCase().includes("official") || target.bountyPerReport === 0 || ["ADMIN", "OWNER"].includes(target.requester?.role);
    const enrichedTarget = {
      ...target,
      isOfficial,
      trustReward: isOfficial ? 5 : 1,
      minTrustRequired: 0
    };

    return res.json({ target: enrichedTarget, hasSubmitted });
  } catch (err) {
    return res.status(500).json({ error: "Failed to fetch target details" });
  }
};

/**
 * Staff approves a pending target to make it live
 */
exports.approveTarget = async (req, res) => {
  try {
    const { id } = req.params;
    const target = await prisma.target.update({
      where: { id },
      data: { status: "ACTIVE" }
    });

    // Log in staff audit
    await prisma.staffAuditLog.create({
      data: {
        staffId: req.user.id,
        action: "APPROVE_TARGET",
        targetId: id
      }
    });

    return res.json({ message: "Target approved and is now LIVE!", target });
  } catch (err) {
    return res.status(500).json({ error: "Failed to approve target" });
  }
};

/**
 * Lookup full report history for any Target ID (UID / Handle)
 */
exports.getTargetReportHistory = async (req, res) => {
  try {
    const rawTargetUid = req.params.targetUid;
    if (!rawTargetUid || !rawTargetUid.trim()) {
      return res.status(400).json({ error: "Target ID is required" });
    }
    const cleanUid = rawTargetUid.trim();

    const campaigns = await prisma.target.findMany({
      where: {
        targetUid: { equals: cleanUid }
      },
      orderBy: { createdAt: "desc" },
      include: {
        requester: { select: { displayName: true, uid: true } },
        proofs: {
          orderBy: { createdAt: "desc" },
          select: {
            id: true,
            status: true,
            createdAt: true,
            reviewedAt: true,
            hunter: { select: { displayName: true, uid: true } }
          }
        }
      }
    });

    let totalApproved = 0;
    let totalPending = 0;
    let totalRejected = 0;

    const history = campaigns.map((c) => {
      const approved = c.proofs.filter((p) => p.status === "APPROVED").length;
      const pending = c.proofs.filter((p) => p.status === "PENDING").length;
      const rejected = c.proofs.filter((p) => p.status === "REJECTED").length;
      totalApproved += approved;
      totalPending += pending;
      totalRejected += rejected;

      return {
        id: c.id,
        platform: c.platform,
        targetUid: c.targetUid,
        targetName: c.targetName,
        category: c.category,
        status: c.status,
        totalQuota: c.totalQuota,
        completedCount: c.completedCount,
        bountyPerReport: c.bountyPerReport,
        createdAt: c.createdAt,
        requesterId: c.requesterId,
        requesterName: c.requester?.displayName || "Anonymous",
        stats: { approved, pending, rejected },
        recentReports: c.proofs.slice(0, 15)
      };
    });

    return res.json({
      targetUid: cleanUid,
      totalCampaigns: campaigns.length,
      totalApprovedReports: totalApproved,
      totalPendingReports: totalPending,
      totalRejectedReports: totalRejected,
      history
    });
  } catch (err) {
    console.error("getTargetReportHistory error:", err);
    return res.status(500).json({ error: "Failed to fetch target report history" });
  }
};

/**
 * Get all targets posted by the logged-in user along with their report submission history
 */
exports.getMyTargetsHistory = async (req, res) => {
  try {
    const myTargets = await prisma.target.findMany({
      where: { requesterId: req.user.id },
      orderBy: { createdAt: "desc" },
      include: {
        proofs: {
          orderBy: { createdAt: "desc" },
          select: {
            id: true,
            status: true,
            screenshotUrl: true,
            createdAt: true,
            reviewedAt: true,
            hunter: { select: { displayName: true, uid: true } }
          }
        }
      }
    });

    const formatted = myTargets.map((t) => ({
      id: t.id,
      platform: t.platform,
      targetUid: t.targetUid,
      targetName: t.targetName,
      category: t.category,
      status: t.status,
      totalQuota: t.totalQuota,
      completedCount: t.completedCount,
      coinCost: t.coinCost,
      bountyPerReport: t.bountyPerReport,
      createdAt: t.createdAt,
      approvedCount: t.proofs.filter((p) => p.status === "APPROVED").length,
      pendingCount: t.proofs.filter((p) => p.status === "PENDING").length,
      rejectedCount: t.proofs.filter((p) => p.status === "REJECTED").length,
      proofs: t.proofs
    }));

    return res.json({ targets: formatted });
  } catch (err) {
    console.error("getMyTargetsHistory error:", err);
    return res.status(500).json({ error: "Failed to fetch your posted targets history" });
  }
};
