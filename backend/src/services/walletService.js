/**
 * Smart Priority Wallet Service
 * Rules:
 * 1. Non-withdrawable coins are consumed FIRST on all in-app purchases (Target packs, clans).
 * 2. Only task-earned bounty coins in withdrawableCoins can be cashed out to UPI.
 * 3. Minimum cashout threshold: 500 Coins (₹50.00).
 */

class WalletService {
  constructor(prisma) {
    this.prisma = prisma;
  }

  /**
   * Deduct coins using Smart Priority Spending
   * @param {string} userId 
   * @param {number} coinAmount 
   * @param {string} reason 
   */
  async spendCoins(userId, coinAmount, reason = "PURCHASE") {
    const cleanCoins = Math.floor(Number(coinAmount));
    if (!Number.isInteger(cleanCoins) || cleanCoins <= 0) {
      throw new Error("Invalid coin amount for purchase");
    }
    coinAmount = cleanCoins;

    return await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.findUnique({ where: { id: userId } });
      if (!user) throw new Error("User not found");

      const totalBalance = user.nonWithdrawableCoins + user.withdrawableCoins;
      if (totalBalance < coinAmount) {
        throw new Error(`Insufficient balance! Required: ${coinAmount} 🪙, Available: ${totalBalance} 🪙`);
      }

      let nonWithdrawableDeduction = 0;
      let withdrawableDeduction = 0;

      if (user.nonWithdrawableCoins >= coinAmount) {
        // Entire amount covered by non-withdrawable credits
        nonWithdrawableDeduction = coinAmount;
      } else {
        // Non-withdrawable completely exhausted, remainder taken from withdrawable
        nonWithdrawableDeduction = user.nonWithdrawableCoins;
        withdrawableDeduction = coinAmount - user.nonWithdrawableCoins;
      }

      const updatedUser = await tx.user.update({
        where: { id: userId },
        data: {
          nonWithdrawableCoins: { decrement: nonWithdrawableDeduction },
          withdrawableCoins: { decrement: withdrawableDeduction }
        }
      });

      // Record in Credit History
      await tx.coinTransaction.create({
        data: {
          userId,
          type: "DEBIT",
          category: "TARGET_DEPLOY",
          amount: coinAmount,
          coinType: nonWithdrawableDeduction > 0 && withdrawableDeduction > 0 ? "mixed" : (nonWithdrawableDeduction > 0 ? "nonWithdrawable" : "withdrawable"),
          title: "🎯 Target Campaign Deployed",
          description: `Paid for ${reason}`,
          balanceAfter: updatedUser.withdrawableCoins + updatedUser.nonWithdrawableCoins
        }
      });

      return {
        success: true,
        spentAmount: coinAmount,
        nonWithdrawableDeducted: nonWithdrawableDeduction,
        withdrawableDeducted: withdrawableDeduction,
        remainingWithdrawable: updatedUser.withdrawableCoins,
        remainingNonWithdrawable: updatedUser.nonWithdrawableCoins,
        reason
      };
    });
  }

  /**
   * Credit task bounty coins strictly to Withdrawable Balance
   * @param {string} userId 
   * @param {number} coinAmount 
   */
  async creditBounty(userId, coinAmount = 10, targetNote = "") {
    return await this.prisma.$transaction(async (tx) => {
      const updatedUser = await tx.user.update({
        where: { id: userId },
        data: {
          withdrawableCoins: { increment: coinAmount }
        }
      });

      await tx.coinTransaction.create({
        data: {
          userId,
          type: "CREDIT",
          category: "BOUNTY_EARNED",
          amount: coinAmount,
          coinType: "withdrawable",
          title: "🎯 Report Bounty Approved",
          description: targetNote ? `Proof verified: ${targetNote}` : "Staff verified your report submission",
          balanceAfter: updatedUser.withdrawableCoins
        }
      });

      return updatedUser;
    });
  }

  /**
   * Create a UPI Cashout Request
   * @param {string} userId 
   * @param {number} coinAmount (Min 500)
   * @param {string} upiId 
   */
  async requestPayout(userId, coinAmount, upiId) {
    const cleanCoins = Math.floor(Number(coinAmount));
    if (!Number.isInteger(cleanCoins) || cleanCoins <= 0) {
      throw new Error("Invalid withdrawal coin amount");
    }
    coinAmount = cleanCoins;

    if (!upiId || !upiId.includes("@")) {
      throw new Error("Invalid UPI ID format (e.g. yourname@oksbi or phone@paytm)");
    }

    return await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.findUnique({ where: { id: userId } });
      if (!user) throw new Error("User not found");

      // Rule: Trust Score must be at least 50% to request UPI cashout!
      const userTrust = user.trustScore !== undefined && user.trustScore !== null ? user.trustScore : 70;
      if (userTrust < 50) {
        throw new Error(`UPI Cashout Frozen: Your Trust Score is ${userTrust}% (Below minimum 50% threshold). Please complete Official Safety Tasks to restore your Trust Score before cashing out!`);
      }

      // Financial Protection: Block concurrent pending withdrawals to prevent double-spending & queue spam
      const activePending = await tx.withdrawalRequest.findFirst({
        where: { userId, status: "PENDING" }
      });
      if (activePending) {
        throw new Error("You already have an active pending withdrawal request in queue! Please wait for it to be processed before submitting another.");
      }

      // Check how many past withdrawals this user has had
      const pastWithdrawalsCount = await tx.withdrawalRequest.count({
        where: { userId, status: { in: ["PAID", "PENDING"] } }
      });

      // First withdrawal is min 150 Coins (₹15.00), subsequent is min 250 Coins (₹25.00)
      const isFirst = pastWithdrawalsCount === 0;
      const minRequiredCoins = isFirst ? 150 : 250;

      if (coinAmount < minRequiredCoins) {
        throw new Error(isFirst 
          ? "1st withdrawal minimum is 150 Coins (₹15.00)!" 
          : "Minimum withdrawal is 250 Coins (₹25.00)!");
      }

      if (user.withdrawableCoins < coinAmount) {
        throw new Error(`Insufficient withdrawable cash! Available: ${user.withdrawableCoins} 🪙 (₹${(user.withdrawableCoins / 10).toFixed(2)})`);
      }

      // Dynamic Platform Fee based on Trust Score:
      // Elite Guardians (95%+) => 0% Fee (VIP Waived)
      // Standard Hunters (70-94%) => 3% Fee
      // Probation Hunters (<70%) => 5% Fee
      let feePercent = 0.03;
      if (userTrust >= 95) {
        feePercent = 0.0;
      } else if (userTrust < 70) {
        feePercent = 0.05;
      }

      const grossInr = coinAmount / 10;
      const platformFee = parseFloat((grossInr * feePercent).toFixed(2));
      const netInr = Math.max(0, parseFloat((grossInr - platformFee).toFixed(2)));

      // Deduct full coin amount from withdrawable balance
      await tx.user.update({
        where: { id: userId },
        data: {
          withdrawableCoins: { decrement: coinAmount }
        }
      });

      const payout = await tx.withdrawalRequest.create({
        data: {
          userId,
          coins: coinAmount,
          inrAmount: netInr, // Net amount transferred to hunter
          upiId,
          status: "PENDING"
        }
      });

      const feeNote = feePercent === 0 
        ? "0% Elite VIP Fee (Waived! 🛡️)" 
        : `${(feePercent * 100).toFixed(0)}% Platform Charge`;

      await tx.coinTransaction.create({
        data: {
          userId,
          type: "DEBIT",
          category: "UPI_CASHOUT",
          amount: coinAmount,
          coinType: "withdrawable",
          title: "🏦 UPI Cashout Requested",
          description: `Gross ₹${grossInr.toFixed(2)} - ₹${platformFee.toFixed(2)} (${feeNote}) = Net ₹${netInr.toFixed(2)} to ${upiId}`,
          balanceAfter: user.withdrawableCoins - coinAmount
        }
      });

      return payout;
    });
  }
}

module.exports = WalletService;
