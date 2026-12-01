const { PrismaClient } = require("@prisma/client");
const WalletService = require("../services/walletService");

const prisma = new PrismaClient();
const walletService = new WalletService(prisma);

exports.getBalance = async (req, res) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user.id },
      select: {
        withdrawableCoins: true,
        nonWithdrawableCoins: true
      }
    });

    const totalCoins = user.withdrawableCoins + user.nonWithdrawableCoins;
    const withdrawableInr = user.withdrawableCoins / 10;
    const nonWithdrawableInr = user.nonWithdrawableCoins / 10;

    const pastCount = await prisma.withdrawalRequest.count({
      where: { userId: req.user.id, status: { in: ["PAID", "PENDING"] } }
    });
    const isFirst = pastCount === 0;
    const minWithdrawalCoins = isFirst ? 150 : 250;
    const minWithdrawalInr = minWithdrawalCoins / 10;

    return res.json({
      totalCoins,
      withdrawableCoins: user.withdrawableCoins,
      withdrawableInr,
      nonWithdrawableCoins: user.nonWithdrawableCoins,
      nonWithdrawableInr,
      isFirstWithdrawal: isFirst,
      minWithdrawalCoins,
      minWithdrawalInr,
      canWithdraw: user.withdrawableCoins >= minWithdrawalCoins
    });
  } catch (err) {
    return res.status(500).json({ error: "Failed to fetch balance" });
  }
};

exports.requestWithdrawal = async (req, res) => {
  try {
    const { coins, upiId } = req.body;
    const amount = parseInt(coins, 10);

    const payout = await walletService.requestPayout(req.user.id, amount, upiId);

    return res.status(201).json({
      message: `Withdrawal request for ₹${payout.inrAmount.toFixed(2)} submitted successfully! Placed in processing queue.`,
      payout
    });
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
};

exports.listWithdrawals = async (req, res) => {
  try {
    const isStaff = ["ADMIN", "OWNER"].includes(req.user.role);
    const filter = isStaff ? {} : { userId: req.user.id };

    const withdrawals = await prisma.withdrawalRequest.findMany({
      where: filter,
      orderBy: { createdAt: "desc" },
      include: {
        user: { select: { displayName: true, uid: true } }
      }
    });

    return res.json(withdrawals);
  } catch (err) {
    return res.status(500).json({ error: "Failed to fetch withdrawals" });
  }
};

exports.processWithdrawal = async (req, res) => {
  try {
    const { id } = req.params;
    const { status, utrNumber, rejectionReason } = req.body; // status: "PAID" or "REJECTED"

    const existing = await prisma.withdrawalRequest.findUnique({ where: { id } });
    if (!existing) return res.status(404).json({ error: "Withdrawal not found" });
    if (existing.status !== "PENDING") {
      return res.status(400).json({ error: `Withdrawal has already been processed as ${existing.status}` });
    }

    const withdrawal = await prisma.$transaction(async (tx) => {
      const updated = await tx.withdrawalRequest.update({
        where: { id },
        data: {
          status,
          utrNumber: utrNumber || null,
          processedByStaffId: req.user.id,
          processedAt: new Date()
        }
      });

      // SECURITY PATCH: If withdrawal is REJECTED, refund coins back to Hunter wallet!
      if (status === "REJECTED") {
        const refundCoins = existing.coins;
        const user = await tx.user.update({
          where: { id: existing.userId },
          data: {
            withdrawableCoins: { increment: refundCoins }
          }
        });

        await tx.coinTransaction.create({
          data: {
            userId: existing.userId,
            type: "CREDIT",
            category: "WITHDRAWAL_REFUND",
            amount: refundCoins,
            coinType: "withdrawable",
            title: "↩️ Cashout Refund (Rejected)",
            description: `Refund of ${refundCoins} 🪙 returned to wallet. Reason: ${rejectionReason || "UPI Payout could not be processed"}`,
            balanceAfter: user.withdrawableCoins
          }
        });
      }

      return updated;
    });

    return res.json({ message: `Payout marked as ${status}${status === 'REJECTED' ? ' and coins refunded to hunter wallet.' : ''}`, withdrawal });
  } catch (err) {
    console.error("processWithdrawal error:", err);
    return res.status(500).json({ error: err.message || "Failed to process withdrawal" });
  }
};


// GET /api/wallet/transactions - User Credit / Transaction History
exports.getTransactionHistory = async (req, res) => {
  try {
    const transactions = await prisma.coinTransaction.findMany({
      where: { userId: req.user.id },
      orderBy: { createdAt: "desc" },
      take: 60
    });

    return res.json({
      transactions,
      count: transactions.length
    });
  } catch (err) {
    console.error("Fetch transactions error:", err);
    return res.status(500).json({ error: "Failed to fetch credit history" });
  }
};

// OWNER ONLY: Grant or Deduct coins from any hunter by 8-digit UID
exports.adjustCoinsByOwner = async (req, res) => {
  try {
    const { targetUid, coinType, action, amount, reason } = req.body;
    
    if (!targetUid || !amount || !action) {
      return res.status(400).json({ error: "Target UID, amount and action are required." });
    }
    const delta = parseInt(amount, 10);
    if (isNaN(delta) || delta <= 0) {
      return res.status(400).json({ error: "Amount must be a positive integer." });
    }

    const targetUser = await prisma.user.findUnique({
      where: { uid: String(targetUid).trim() }
    });

    if (!targetUser) {
      return res.status(404).json({ error: `User with UID ${targetUid} not found!` });
    }

    const isWithdrawable = coinType === "withdrawable";
    const currentBal = isWithdrawable ? (targetUser.withdrawableCoins || 0) : (targetUser.nonWithdrawableCoins || 0);
    
    let newBal;
    if (action === "ADD") {
      newBal = currentBal + delta;
    } else if (action === "DEDUCT") {
      newBal = Math.max(0, currentBal - delta);
    } else {
      return res.status(400).json({ error: "Invalid action. Use ADD or DEDUCT." });
    }

    const updateData = isWithdrawable
      ? { withdrawableCoins: newBal }
      : { nonWithdrawableCoins: newBal };

    const updatedUser = await prisma.user.update({
      where: { id: targetUser.id },
      data: updateData,
      select: {
        id: true,
        uid: true,
        displayName: true,
        role: true,
        withdrawableCoins: true,
        nonWithdrawableCoins: true
      }
    });

    // Record in User Credit History
    await prisma.coinTransaction.create({
      data: {
        userId: targetUser.id,
        type: action === "ADD" ? "CREDIT" : "DEBIT",
        category: action === "ADD" ? "OWNER_GRANT" : "OWNER_PENALTY",
        amount: delta,
        coinType,
        title: action === "ADD" ? "👑 Owner Special Coin Grant" : "⚠️ Owner Coin Penalty / Deduction",
        description: reason || (action === "ADD" ? "Direct grant from Platform Owner" : "Balance adjustment by Owner"),
        balanceAfter: newBal
      }
    });

    // Audit log
    await prisma.staffAuditLog.create({
      data: {
        staffId: req.user.id,
        action: action === "ADD" ? "OWNER_CREDIT_COINS" : "OWNER_DEBIT_COINS",
        hunterId: targetUser.id,
        reason: `${action === "ADD" ? "Credited" : "Debited"} ${delta} ${coinType} coins. Note: ${reason || "Supreme Owner Adjustment"}`
      }
    });

    return res.json({
      success: true,
      message: `Successfully ${action === "ADD" ? "added" : "deducted"} ${delta} ${coinType} coins for ${targetUser.displayName} (UID: ${targetUser.uid})!`,
      user: updatedUser
    });
  } catch (err) {
    console.error("Coin adjustment error:", err);
    return res.status(500).json({ error: err.message || "Failed to adjust coins" });
  }
};
