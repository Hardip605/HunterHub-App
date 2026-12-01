const { PrismaClient } = require("@prisma/client");
const WalletService = require("../services/walletService");

const prisma = new PrismaClient();
const walletService = new WalletService(prisma);

/**
 * Hunter submits execution proof
 */
exports.submitProof = async (req, res) => {
  try {
    const { targetId } = req.body;
    let screenshotUrl = req.body.screenshotUrl;

    if (req.file) {
      screenshotUrl = `/uploads/${req.file.filename}`;
    }

    if (!targetId || !screenshotUrl) {
      return res.status(400).json({ error: "Target ID and screenshot proof are required" });
    }

    // Check if target is valid and active
    const target = await prisma.target.findUnique({
      where: { id: targetId },
      include: { requester: true }
    });
    if (!target || target.status !== "ACTIVE" || target.completedCount >= target.totalQuota) {
      return res.status(400).json({ error: "Target is not active or quota is already completed!" });
    }

    // SECURITY PATCH 3: Anti-Exploit - Cannot submit proof for your own target!
    if (target.requesterId === req.user.id) {
      return res.status(403).json({ error: "Exploit Blocked: You cannot submit proof or claim bounty on your own posted target!" });
    }

    // TRUST SCORE ENFORCEMENT & OFFICIAL TASK RULES
    const hunter = await prisma.user.findUnique({ where: { id: req.user.id } });
    if (!hunter) return res.status(404).json({ error: "Hunter user not found" });

    const hunterTrust = hunter.trustScore !== undefined && hunter.trustScore !== null ? hunter.trustScore : 70;
    const isOfficial = target.packType === "OFFICIAL" || target.category.toLowerCase().includes("official") || target.bountyPerReport === 0;

    // Anti-Collusion: Block same-device or same-IP self-hunting via alt accounts on private targets
    if (target.requester && !isOfficial) {
      if (target.requester.ipAddress && hunter.ipAddress && target.requester.ipAddress === hunter.ipAddress) {
        return res.status(403).json({ error: "Anti-Farming Block: You cannot hunt targets posted from the same WiFi/IP network." });
      }
      if (target.requester.deviceId && hunter.deviceId && target.requester.deviceId === hunter.deviceId) {
        return res.status(403).json({ error: "Anti-Farming Block: You cannot hunt targets posted from the same phone/device." });
      }
    }

    // SECURITY PATCH 4: Prevent quota flooding / oversubscription
    const activeOrPendingCount = await prisma.proofSubmission.count({
      where: {
        targetId,
        status: { in: ["APPROVED", "PENDING"] }
      }
    });
    if (activeOrPendingCount >= target.totalQuota + 3) {
      return res.status(400).json({ error: "Target quota is already fully reserved with pending verification proofs!" });
    }

    // Rule: One target = One submission per Hunter
    const existing = await prisma.proofSubmission.findFirst({
      where: { targetId, hunterId: req.user.id }
    });

    if (existing) {
      return res.status(400).json({ error: "You have already submitted proof for this target!" });
    }

    const proof = await prisma.proofSubmission.create({
      data: {
        targetId,
        hunterId: req.user.id,
        screenshotUrl,
        status: "PENDING"
      }
    });

    return res.status(201).json({
      message: "Proof submitted successfully! Placed in verification queue.",
      proofId: proof.id,
      status: "PENDING"
    });
  } catch (err) {
    console.error("Submit Proof Error:", err);
    return res.status(500).json({ error: "Failed to submit proof" });
  }
};

/**
 * Staff requests next available proof to review
 * Enforces 120-second Concurrency Lock
 */
exports.getNextPendingProofForReview = async (req, res) => {
  try {
    const now = new Date();

    // Find a pending proof that is either NOT locked or whose lock has expired
    // Conflict-of-interest check: Staff cannot review their own hunter submissions!
    const candidate = await prisma.proofSubmission.findFirst({
      where: {
        status: "PENDING",
        hunterId: { not: req.user.id },
        OR: [
          { lockedByStaffId: null },
          { lockExpiresAt: { lt: now } },
          { lockedByStaffId: req.user.id } // Already locked by this staff member
        ]
      },
      orderBy: { createdAt: "asc" },
      include: {
        target: true,
        hunter: {
          select: { displayName: true, uid: true, trustScore: true, avatarUrl: true }
        }
      }
    });

    if (!candidate) {
      return res.json({ message: "No pending proofs in queue!", proof: null });
    }

    // Apply 120s Concurrency Lock
    const lockExpiresAt = new Date(Date.now() + 120 * 1000); // 120 seconds
    const lockedProof = await prisma.proofSubmission.update({
      where: { id: candidate.id },
      data: {
        lockedByStaffId: req.user.id,
        lockExpiresAt
      },
      include: {
        target: true,
        hunter: {
          select: { displayName: true, uid: true, trustScore: true, avatarUrl: true }
        }
      }
    });

    return res.json({ proof: lockedProof, lockExpiresSeconds: 120 });
  } catch (err) {
    return res.status(500).json({ error: "Failed to fetch review queue" });
  }
};

/**
 * Staff Approves Proof -> Strictly post-approval bounty credit
 */
exports.approveProof = async (req, res) => {
  try {
    const { id } = req.params;

    const proof = await prisma.proofSubmission.findUnique({
      where: { id },
      include: { target: true, hunter: { include: { clanMemberships: true } } }
    });

    if (!proof) return res.status(404).json({ error: "Proof not found" });
    if (proof.status !== "PENDING") {
      return res.status(400).json({ error: `Proof is already ${proof.status}` });
    }

    // Anti-Fraud Integrity Rule: Staff members cannot approve their own hunter proof submissions!
    if (proof.hunterId === req.user.id) {
      return res.status(403).json({ error: "Integrity Violation: You cannot review or approve your own hunter proof submission!" });
    }

    // SECURITY PATCH 4: Prevent overpaying hunters beyond paid totalQuota!
    if (proof.target.completedCount >= proof.target.totalQuota) {
      return res.status(400).json({ error: "Quota Fulfilled: Target has already reached 100% completed reports. Cannot approve additional proofs." });
    }

    const bountyToCredit = Math.max(0, proof.target.bountyPerReport || 0);
    const isOfficial = proof.target.packType === "OFFICIAL" || proof.target.category.toLowerCase().includes("official") || bountyToCredit === 0;
    const trustGain = isOfficial ? 5 : 1; // Official task gives +5% Trust boost; regular gives +1%
    const currentTrust = proof.hunter?.trustScore !== undefined && proof.hunter?.trustScore !== null ? proof.hunter.trustScore : 70;
    const newTrustScore = Math.min(100, currentTrust + trustGain);

    // ATOMIC TRANSACTION: Credits bounty & marks approved in one single safe transaction
    await prisma.$transaction(async (tx) => {
      // Step 0: Atomic concurrency check inside transaction
      const currentTarget = await tx.target.findUnique({
        where: { id: proof.targetId }
      });
      if (!currentTarget || currentTarget.completedCount >= currentTarget.totalQuota) {
        throw new Error("Target quota has already reached 100% completed reports");
      }

      // Step 1: Update Hunter Trust Score and Withdrawable Balance (if bounty > 0)
      const updateData = {
        trustScore: newTrustScore
      };
      if (bountyToCredit > 0) {
        updateData.withdrawableCoins = { increment: bountyToCredit };
      }

      const hunter = await tx.user.update({
        where: { id: proof.hunterId },
        data: updateData
      });

      if (bountyToCredit > 0) {
        await tx.coinTransaction.create({
          data: {
            userId: proof.hunterId,
            type: "CREDIT",
            category: "BOUNTY_EARNED",
            amount: bountyToCredit,
            coinType: "withdrawable",
            title: isOfficial ? "🛡️ Official Task Bounty Approved" : "🎯 Target Bounty Approved",
            description: `Verified report for Target #${currentTarget.targetUid} (${currentTarget.platform}) • Trust Score +${trustGain}% (Now ${newTrustScore}%)`,
            balanceAfter: hunter.withdrawableCoins
          }
        });
      } else {
        await tx.coinTransaction.create({
          data: {
            userId: proof.hunterId,
            type: "CREDIT",
            category: "TRUST_BOOST",
            amount: 0,
            coinType: "withdrawable",
            title: "🛡️ Official Safety Trust Boost",
            description: `Verified official community report #${currentTarget.targetUid} • Gained +${trustGain}% Trust Score (Now ${newTrustScore}%)`,
            balanceAfter: hunter.withdrawableCoins
          }
        });
      }

      // Step 2: Mark proof as APPROVED
      await tx.proofSubmission.update({
        where: { id },
        data: {
          status: "APPROVED",
          reviewedByStaffId: req.user.id,
          reviewedAt: new Date(),
          lockedByStaffId: null
        }
      });

      // Step 3: Increment Target Completed Quota
      const newCompletedCount = currentTarget.completedCount + 1;
      const targetStatus = newCompletedCount >= currentTarget.totalQuota ? "COMPLETED" : "ACTIVE";

      await tx.target.update({
        where: { id: proof.targetId },
        data: {
          completedCount: newCompletedCount,
          status: targetStatus
        }
      });

      // Step 4: Add +10 Clan EXP if Hunter is in a clan
      if (proof.hunter.clanMemberships && proof.hunter.clanMemberships.length > 0) {
        const clanId = proof.hunter.clanMemberships[0].clanId;
        await tx.clan.update({
          where: { id: clanId },
          data: { exp: { increment: 10 } }
        });
        await tx.clanMember.update({
          where: { id: proof.hunter.clanMemberships[0].id },
          data: { contributedHunts: { increment: 1 } }
        });
      }

      // Step 5: Log in staff audit
      await tx.staffAuditLog.create({
        data: {
          staffId: req.user.id,
          action: "APPROVE_PROOF",
          targetId: proof.targetId,
          hunterId: proof.hunterId,
          submissionId: proof.id
        }
      });

      // Step 6: Referral Milestone Rewards for Referrer
      // Milestone 2: 1st verified report -> Referrer gets +5 Non-Withdrawable Coins
      // Milestone 3: 3rd verified report -> Referrer gets +10 WITHDRAWABLE Coins (Real Cash!)
      const referral = await tx.referral.findUnique({
        where: { referredUserId: proof.hunterId }
      });

      if (referral) {
        const approvedCount = await tx.proofSubmission.count({
          where: { hunterId: proof.hunterId, status: "APPROVED" }
        });

        // 1st Hunt Milestone: +5 Non-Withdrawable Coins to Referrer
        if (!referral.firstHuntRewarded && approvedCount >= 1) {
          const referrerUser = await tx.user.update({
            where: { id: referral.referrerId },
            data: { nonWithdrawableCoins: { increment: 5 } }
          });
          await tx.referral.update({
            where: { id: referral.id },
            data: { firstHuntRewarded: true }
          });
          await tx.coinTransaction.create({
            data: {
              userId: referral.referrerId,
              type: "CREDIT",
              category: "REFERRAL_BONUS",
              amount: 5,
              coinType: "nonWithdrawable",
              title: "🎯 Referral 1st Hunt Bonus (+5 🪙)",
              description: `Referred Hunter #${proof.hunter.uid} completed their 1st verified report!`,
              balanceAfter: referrerUser.nonWithdrawableCoins + referrerUser.withdrawableCoins
            }
          });
        }

        // 3rd Hunt Milestone: +10 WITHDRAWABLE Coins to Referrer (Eligible for Cashout!)
        if (!referral.thirdHuntRewarded && approvedCount >= 3) {
          const referrerUser = await tx.user.update({
            where: { id: referral.referrerId },
            data: { withdrawableCoins: { increment: 10 } }
          });
          await tx.referral.update({
            where: { id: referral.id },
            data: { thirdHuntRewarded: true }
          });
          await tx.coinTransaction.create({
            data: {
              userId: referral.referrerId,
              type: "CREDIT",
              category: "REFERRAL_BONUS",
              amount: 10,
              coinType: "withdrawable",
              title: "💰 Referral 3 Hunts Cash Bonus (+10 🪙 Withdrawable)",
              description: `Referred Hunter #${proof.hunter.uid} completed 3 verified reports! Awarded 10 Withdrawable Coins.`,
              balanceAfter: referrerUser.nonWithdrawableCoins + referrerUser.withdrawableCoins
            }
          });
        }
      }
    });

    const rewardNotice = bountyToCredit > 0
      ? `${bountyToCredit} Coins credited and Trust Score increased by +${trustGain}% (Now ${newTrustScore}%)!`
      : `Trust Score increased by +${trustGain}% (Now ${newTrustScore}%) via Official Task!`;

    return res.json({
      message: `Proof approved! ${rewardNotice}`,
      trustGain,
      newTrustScore,
      bountyCoins: bountyToCredit
    });
  } catch (err) {
    console.error("Approve Proof Error:", err);
    return res.status(500).json({ error: "Failed to approve proof" });
  }
};

/**
 * Staff Rejects Proof -> MANDATORY REASON REQUIRED
 */
exports.rejectProof = async (req, res) => {
  try {
    const { id } = req.params;
    const { reason } = req.body;

    if (!reason || reason.trim().length === 0) {
      return res.status(400).json({
        error: "Rejection reason is mandatory! Please select or provide a reason."
      });
    }

    const proof = await prisma.proofSubmission.findUnique({ where: { id } });
    if (!proof) return res.status(404).json({ error: "Proof not found" });

    // Anti-Fraud Integrity Rule: Staff members cannot reject their own hunter proof submissions!
    if (proof.hunterId === req.user.id) {
      return res.status(403).json({ error: "Integrity Violation: You cannot review or reject your own hunter proof submission!" });
    }

    // Mark as REJECTED
    await prisma.proofSubmission.update({
      where: { id },
      data: {
        status: "REJECTED",
        rejectionReason: reason.trim(),
        reviewedByStaffId: req.user.id,
        reviewedAt: new Date(),
        lockedByStaffId: null
      }
    });

    // Penalize Hunter Trust Score on rejected proof:
    // -5% for regular mistake, -10% for fake screenshot / repeat spam
    const hunterUser = await prisma.user.findUnique({ where: { id: proof.hunterId } });
    const isMajor = ["FAKE", "SPAM", "DUPLICATE", "FRAUD"].some(k => reason.toUpperCase().includes(k));
    const penalty = isMajor ? 10 : 5;
    const clampedScore = Math.max(0, (hunterUser?.trustScore !== undefined && hunterUser?.trustScore !== null ? hunterUser.trustScore : 70) - penalty);

    await prisma.user.update({
      where: { id: proof.hunterId },
      data: {
        trustScore: clampedScore
      }
    });

    // Staff Audit Log
    await prisma.staffAuditLog.create({
      data: {
        staffId: req.user.id,
        action: "REJECT_PROOF",
        targetId: proof.targetId,
        hunterId: proof.hunterId,
        submissionId: proof.id,
        reason: reason.trim()
      }
    });

    return res.json({
      message: `Proof rejected. Mandatory reason logged. Trust Score penalized by -${penalty}% (Now ${clampedScore}%).`,
      reason: reason.trim(),
      penalty,
      newTrustScore: clampedScore
    });
  } catch (err) {
    return res.status(500).json({ error: "Failed to reject proof" });
  }
};

/**
 * Owner Overrule: Reverse a staff rejection, credit coins & restore Trust Score
 */
exports.ownerOverrule = async (req, res) => {
  try {
    const { id } = req.params;

    const proof = await prisma.proofSubmission.findUnique({
      where: { id },
      include: { target: true, hunter: true }
    });

    if (!proof) return res.status(404).json({ error: "Proof not found" });
    if (proof.status !== "REJECTED") {
      return res.status(400).json({ error: "Only rejected proofs can be overruled" });
    }

    if (proof.target.completedCount >= proof.target.totalQuota) {
      return res.status(400).json({ error: "Target campaign quota is already 100% completed. Cannot overrule." });
    }

    const bountyToCredit = Math.max(0, proof.target.bountyPerReport || 0);

    await prisma.$transaction(async (tx) => {
      // Step 1: Credit coins to Hunter and restore Trust Score (+5%)
      const currentTrust = proof.hunter?.trustScore !== undefined && proof.hunter?.trustScore !== null ? proof.hunter.trustScore : 70;
      const restoredTrust = Math.min(100, currentTrust + 5);

      const updateData = { trustScore: restoredTrust };
      if (bountyToCredit > 0) {
        updateData.withdrawableCoins = { increment: bountyToCredit };
      }

      const updatedHunter = await tx.user.update({
        where: { id: proof.hunterId },
        data: updateData
      });

      if (bountyToCredit > 0) {
        await tx.coinTransaction.create({
          data: {
            userId: proof.hunterId,
            type: "CREDIT",
            category: "BOUNTY_EARNED",
            amount: bountyToCredit,
            coinType: "withdrawable",
            title: "👑 Owner Overrule Bounty Approved",
            description: `Proof on Target #${proof.target.targetUid} verified by Supreme Owner • Trust Score restored to ${restoredTrust}%`,
            balanceAfter: updatedHunter.withdrawableCoins
          }
        });
      }

      // Step 2: Mark as Approved
      await tx.proofSubmission.update({
        where: { id },
        data: {
          status: "APPROVED",
          reviewedByStaffId: req.user.id,
          reviewedAt: new Date()
        }
      });

      // Step 3: Increment Target Completed Quota
      const newCompleted = proof.target.completedCount + 1;
      await tx.target.update({
        where: { id: proof.targetId },
        data: {
          completedCount: newCompleted,
          status: newCompleted >= proof.target.totalQuota ? "COMPLETED" : "ACTIVE"
        }
      });

      // Step 4: Mark audit log as overruled
      await tx.staffAuditLog.updateMany({
        where: { submissionId: id },
        data: { overruledByOwner: true }
      });
    });

    return res.json({
      message: `Owner successfully overruled rejection! ${bountyToCredit} Coins credited & Trust Score restored to Hunter.`
    });
  } catch (err) {
    console.error("Owner overrule error:", err);
    return res.status(500).json({ error: "Failed to overrule rejection" });
  }
};
