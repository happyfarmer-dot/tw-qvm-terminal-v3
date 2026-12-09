import { getRiskProfilePolicy } from './riskProfile';
import type {
  PortfolioSizingResult,
  SectorExposure,
  SizedAllocation,
  SizingCandidate,
  SizingConfig,
  ValuationProfile,
} from './types';

function resolveSizingBucket(
  profile?: ValuationProfile
): 'bondEtf' | 'marketFactorEtf' | 'highDivEtf' | 'individualStock' {
  if (profile === 'etf_bond') return 'bondEtf';
  if (profile === 'etf_market_factor') return 'marketFactorEtf';
  if (profile === 'etf_high_dividend') return 'highDivEtf';
  return 'individualStock';
}

export function suggestWeightBoundsForCount(
  count: number,
  mode: 'SATELLITE' | 'FULL'
): { minWeightPct: number; maxWeightPct: number } {
  if (count <= 0) return { minWeightPct: 4, maxWeightPct: 6 };
  if (mode === 'FULL' && count >= 17) {
    return { minWeightPct: 4, maxWeightPct: 6 };
  }
  const eq = 100 / count;
  return {
    minWeightPct: Math.max(2, Math.floor(eq * 0.65 * 10) / 10),
    maxWeightPct: Math.min(25, Math.ceil(eq * 1.45 * 10) / 10),
  };
}

export function iterativeCapWeights(
  rawWeights: number[],
  minWeightPct: number,
  maxWeightPct: number
): { weights: number[]; cappedFlags: boolean[]; flooredFlags: boolean[] } {
  const n = rawWeights.length;
  if (n === 0) return { weights: [], cappedFlags: [], flooredFlags: [] };

  const minW = Math.max(0, minWeightPct);
  const maxW = Math.max(minW, maxWeightPct);

  if (n * maxW < 100 - 1e-6) {
    return {
      weights: rawWeights.map(() => maxW),
      cappedFlags: rawWeights.map(() => true),
      flooredFlags: rawWeights.map(() => false),
    };
  }

  if (n * minW > 100 + 1e-6) {
    const eq = 100 / n;
    return {
      weights: rawWeights.map(() => eq),
      cappedFlags: rawWeights.map(() => false),
      flooredFlags: rawWeights.map(() => true),
    };
  }

  const fixed = new Array<boolean>(n).fill(false);
  const result = new Array<number>(n).fill(0);
  const cappedFlags = new Array<boolean>(n).fill(false);
  const flooredFlags = new Array<boolean>(n).fill(false);

  const rawSum = rawWeights.reduce((acc, w) => acc + (Number.isFinite(w) && w > 0 ? w : 0), 0);
  const baseWeights =
    rawSum > 0
      ? rawWeights.map((w) => ((Number.isFinite(w) && w > 0 ? w : 0) / rawSum) * 100)
      : rawWeights.map(() => 100 / n);

  let remainingTarget = 100;

  for (let iter = 0; iter < n + 4; iter++) {
    let freeRawSum = 0;
    for (let i = 0; i < n; i++) {
      if (!fixed[i]) freeRawSum += baseWeights[i];
    }
    const freeCount = fixed.filter((f) => !f).length;
    if (freeCount === 0) break;

    let anyFixed = false;
    for (let i = 0; i < n; i++) {
      if (fixed[i]) continue;
      result[i] =
        freeRawSum > 0
          ? (baseWeights[i] / freeRawSum) * remainingTarget
          : remainingTarget / freeCount;
    }

    for (let i = 0; i < n; i++) {
      if (fixed[i]) continue;
      if (result[i] > maxW + 1e-9) {
        result[i] = maxW;
        fixed[i] = true;
        cappedFlags[i] = true;
        remainingTarget -= maxW;
        anyFixed = true;
      } else if (result[i] < minW - 1e-9) {
        result[i] = minW;
        fixed[i] = true;
        flooredFlags[i] = true;
        remainingTarget -= minW;
        anyFixed = true;
      }
    }
    if (!anyFixed) break;
  }

  const currentSum = result.reduce((a, b) => a + b, 0);
  const diff = 100 - currentSum;
  if (Math.abs(diff) > 1e-9) {
    const freeIdx = result.findIndex((_, i) => !fixed[i]);
    if (freeIdx >= 0) {
      result[freeIdx] = Math.max(minW, Math.min(maxW, result[freeIdx] + diff));
    }
  }

  return { weights: result, cappedFlags, flooredFlags };
}

/**
 * 台股反波動率倉位配置演算法：自動換算張（1,000 股）與零股，並檢核電子/半導體產業集中度上限
 */
export function calculatePortfolioSizing(
  candidates: SizingCandidate[],
  config: SizingConfig
): PortfolioSizingResult {
  const warnings: string[] = [];
  const totalCapital =
    Number.isFinite(config.totalActiveCapital) && config.totalActiveCapital > 0
      ? config.totalActiveCapital
      : 0;

  if (candidates.length === 0) {
    return {
      allocations: [],
      sectorExposures: [],
      totalWeightPct: 0,
      totalAllocatedAmount: 0,
      cashReservePct: 100,
      warnings: ['尚未選入任何台股配置標的。'],
    };
  }

  const invVols = candidates.map((c) => {
    const safeVol = Number.isFinite(c.annualizedVolPct) && c.annualizedVolPct > 1 ? c.annualizedVolPct : 25;
    return 1 / safeVol;
  });

  // v3.0 Core-Satellite 模式（預設 50% 0050 核心 ＋ 30% 引擎 A 防禦衛星 ＋ 20% 引擎 B 進攻衛星，結合連續風險預算現金緩衝）
  const sizingMode = config.sizingMode ?? 'BUCKETED';
  const riskBudget = Number.isFinite(config.riskBudgetPct)
    ? Math.max(30, Math.min(100, config.riskBudgetPct as number))
    : 100;
  const useRbBuffer =
    sizingMode === 'CORE_SATELLITE' && (config.applyRiskBudgetCashBuffer ?? true);
  const investablePct = useRbBuffer
    ? Number((70 + 30 * ((riskBudget - 30) / 70)).toFixed(2))
    : 100;
  const riskBudgetCashBufferPct = Number(Math.max(0, 100 - investablePct).toFixed(2));

  const resolveCoreSatelliteSleeve = (
    c: SizingCandidate
  ): '0050 市值核心' | '引擎 A 防禦衛星' | '引擎 B 進攻衛星' => {
    if (c.symbol === '0050' || c.valuationProfile === 'etf_market_factor') {
      return '0050 市值核心';
    }
    if (c.enginePositioning === 'ALPHA_GROWTH') {
      return '引擎 B 進攻衛星';
    }
    return '引擎 A 防禦衛星';
  };

  if (sizingMode === 'CORE_SATELLITE') {
    const coreTarget = Math.max(0, config.core0050Pct ?? 50);
    const defTarget = Math.max(0, config.defensiveSatellitePct ?? 30);
    const alphaTarget = Math.max(0, config.alphaSatellitePct ?? 20);
    const sleeves = candidates.map((c) => resolveCoreSatelliteSleeve(c));
    const distinctSleeves = Array.from(new Set(sleeves));
    const sleeveTargetMap: Record<'0050 市值核心' | '引擎 A 防禦衛星' | '引擎 B 進攻衛星', number> = {
      '0050 市值核心': coreTarget,
      '引擎 A 防禦衛星': defTarget,
      '引擎 B 進攻衛星': alphaTarget,
    };

    const activeSleeveSum = distinctSleeves.reduce((acc, s) => acc + sleeveTargetMap[s], 0);
    const sleeveBudget: Record<string, number> = {};
    distinctSleeves.forEach((s) => {
      sleeveBudget[s] =
        activeSleeveSum > 0
          ? (sleeveTargetMap[s] / activeSleeveSum) * investablePct
          : investablePct / distinctSleeves.length;
    });

    if (!distinctSleeves.includes('0050 市值核心') && coreTarget > 0) {
      warnings.push('核心衛星模式未選入 0050（或市值型 ETF），已將核心預算自動按比例重分配至已選衛星標的。');
    }
    if (riskBudgetCashBufferPct > 0) {
      warnings.push(
        `依當前連續風險預算 ${riskBudget.toFixed(0)}%，系統自動保留 ${riskBudgetCashBufferPct.toFixed(1)}% 新台幣現金緩衝（可投資上限 ${investablePct.toFixed(1)}%）。`
      );
    }

    const sleeveInvSum: Record<string, number> = {};
    candidates.forEach((_, idx) => {
      const s = sleeves[idx];
      sleeveInvSum[s] = (sleeveInvSum[s] ?? 0) + invVols[idx];
    });

    const rawWeights = candidates.map((_, idx) => {
      const s = sleeves[idx];
      const sSum = sleeveInvSum[s] ?? 1;
      return (invVols[idx] / sSum) * sleeveBudget[s];
    });

    const sectorCap = Math.max(10, Math.min(100, config.sectorCapPct));
    const sectorUnscaledSums = new Map<string, number>();
    candidates.forEach((c, idx) => {
      sectorUnscaledSums.set(c.sector, (sectorUnscaledSums.get(c.sector) ?? 0) + rawWeights[idx]);
    });

    const sectorScaleFactor = new Map<string, number>();
    const cappedSectors = new Set<string>();
    sectorUnscaledSums.forEach((sumW, sector) => {
      const isCoreEtfSector = sector.includes('ETF');
      if (!isCoreEtfSector && sumW > sectorCap + 1e-6) {
        warnings.push(
          `產業集中度警告：「${sector}」合計權重達 ${sumW.toFixed(1)}%，超過上限 ${sectorCap}%！`
        );
        if (config.applySectorScaling) {
          sectorScaleFactor.set(sector, sectorCap / sumW);
          cappedSectors.add(sector);
        } else {
          sectorScaleFactor.set(sector, 1);
        }
      } else {
        sectorScaleFactor.set(sector, 1);
      }
    });

    const finalWeights = candidates.map(
      (c, idx) => rawWeights[idx] * (sectorScaleFactor.get(c.sector) ?? 1)
    );

    const redistributeExcess = config.redistributeSectorExcess ?? true;
    if (config.applySectorScaling && redistributeExcess && cappedSectors.size > 0) {
      for (let iter = 0; iter < 5; iter++) {
        const currentTotal = finalWeights.reduce((a, b) => a + b, 0);
        const excess = investablePct - currentTotal;
        if (excess <= 1e-4) break;
        const eligibleIndices = candidates
          .map((c, i) => ({ c, i }))
          .filter(({ c }) => !cappedSectors.has(c.sector))
          .map(({ i }) => i);
        if (eligibleIndices.length === 0) break;
        const eligSum = eligibleIndices.reduce((acc, i) => acc + invVols[i], 0);
        if (eligSum <= 0) break;
        for (const i of eligibleIndices) {
          finalWeights[i] += (invVols[i] / eligSum) * excess;
        }
      }
    }

    const sectorFinalSums = new Map<string, number>();
    const allocations: SizedAllocation[] = candidates.map((c, idx) => {
      const scale = sectorScaleFactor.get(c.sector) ?? 1;
      const finalWeight = finalWeights[idx];
      sectorFinalSums.set(c.sector, (sectorFinalSums.get(c.sector) ?? 0) + finalWeight);
      const allocatedAmount = Math.round((totalCapital * finalWeight) / 100);
      const safePrice = Number.isFinite(c.price) && c.price > 0 ? c.price : 1;
      const suggestedShares = Math.floor(allocatedAmount / safePrice);
      return {
        candidate: c,
        rawInverseVolWeightPct: Number(rawWeights[idx].toFixed(2)),
        constrainedWeightPct: Number(rawWeights[idx].toFixed(2)),
        finalWeightPct: Number(finalWeight.toFixed(4)),
        allocatedAmount,
        suggestedShares,
        twLots: Math.floor(suggestedShares / 1000),
        twOddShares: suggestedShares % 1000,
        isCappedAtMax: false,
        isFlooredAtMin: false,
        sectorScaledDown: scale < 1,
        sleeveLabel: sleeves[idx],
      };
    });

    const sectorExposures: SectorExposure[] = Array.from(sectorUnscaledSums.entries())
      .map(([sector, unscaled]) => {
        const finalW = sectorFinalSums.get(sector) ?? unscaled;
        return {
          sector,
          unscaledWeightPct: Number(unscaled.toFixed(2)),
          finalWeightPct: Number(finalW.toFixed(2)),
          exceedsCap: !sector.includes('ETF') && unscaled > sectorCap + 1e-6,
          capPct: sectorCap,
        };
      })
      .sort((a, b) => b.finalWeightPct - a.finalWeightPct);

    const totalWeightPct = Number(
      allocations.reduce((acc, a) => acc + a.finalWeightPct, 0).toFixed(4)
    );
    const totalAllocatedAmount = allocations.reduce((acc, a) => acc + a.allocatedAmount, 0);
    const cashReservePct = Number(Math.max(0, 100 - totalWeightPct).toFixed(2));

    return {
      allocations,
      sectorExposures,
      totalWeightPct,
      totalAllocatedAmount,
      cashReservePct,
      riskBudgetCashBufferPct,
      warnings,
    };
  }

  // v2.2 分桶反波動率配置：當選入跨資產（債券 ETF / 市值 ETF / 高息 ETF / 個股）且未指定 UNIFIED 時，
  // 先依風險屬性四大桶目標比例切分預算，再於桶內做反波動率配置，避免低波動債券過度擠壓個股
  const buckets = candidates.map((c) => resolveSizingBucket(c.valuationProfile));
  const distinctBuckets = Array.from(new Set(buckets));

  let rawInverseVolWeightsPct: number[];
  if (sizingMode === 'BUCKETED' && distinctBuckets.length > 1) {
    const policy = getRiskProfilePolicy(config.riskProfile ?? 'BALANCED');
    const targetMap = {
      bondEtf: policy.targetAllocation.bondEtfPct,
      marketFactorEtf: policy.targetAllocation.marketFactorEtfPct,
      highDivEtf: policy.targetAllocation.highDivEtfPct,
      individualStock: policy.targetAllocation.individualStockPct,
    };
    const activeTargetSum = distinctBuckets.reduce((acc, b) => acc + targetMap[b], 0);
    const bucketBudget: Record<string, number> = {};
    distinctBuckets.forEach((b) => {
      bucketBudget[b] = activeTargetSum > 0 ? (targetMap[b] / activeTargetSum) * 100 : 100 / distinctBuckets.length;
    });

    const bucketInvSum: Record<string, number> = {};
    candidates.forEach((_, idx) => {
      const b = buckets[idx];
      bucketInvSum[b] = (bucketInvSum[b] ?? 0) + invVols[idx];
    });

    rawInverseVolWeightsPct = candidates.map((_, idx) => {
      const b = buckets[idx];
      const bSum = bucketInvSum[b] ?? 1;
      return (invVols[idx] / bSum) * bucketBudget[b];
    });
  } else {
    const invVolSum = invVols.reduce((acc, v) => acc + v, 0);
    rawInverseVolWeightsPct = invVols.map((v) =>
      invVolSum > 0 ? (v / invVolSum) * 100 : 100 / candidates.length
    );
  }

  const { weights: constrainedWeights, cappedFlags, flooredFlags } = iterativeCapWeights(
    rawInverseVolWeightsPct,
    config.minWeightPct,
    config.maxWeightPct
  );

  if (candidates.length * config.maxWeightPct < 100 - 1e-6) {
    warnings.push(
      `候選檔數 (${candidates.length} 檔) × 單股上限 (${config.maxWeightPct}%) = ${(
        candidates.length * config.maxWeightPct
      ).toFixed(1)}% < 100%，剩餘資金保留為新台幣現金；可點擊「依檔數自動微調上限」或新增標的。`
    );
  }

  const sectorCap = Math.max(10, Math.min(100, config.sectorCapPct));
  const sectorUnscaledSums = new Map<string, number>();
  candidates.forEach((c, idx) => {
    sectorUnscaledSums.set(c.sector, (sectorUnscaledSums.get(c.sector) ?? 0) + constrainedWeights[idx]);
  });

  const sectorScaleFactor = new Map<string, number>();
  const cappedSectors = new Set<string>();
  sectorUnscaledSums.forEach((sumW, sector) => {
    if (sumW > sectorCap + 1e-6) {
      warnings.push(
        `產業集中度警告：「${sector}」合計權重達 ${sumW.toFixed(1)}%，超過上限 ${sectorCap}%（嚴防台股電子/半導體過度集中）！`
      );
      if (config.applySectorScaling) {
        sectorScaleFactor.set(sector, sectorCap / sumW);
        cappedSectors.add(sector);
      } else {
        sectorScaleFactor.set(sector, 1);
      }
    } else {
      sectorScaleFactor.set(sector, 1);
    }
  });

  const finalWeights = candidates.map((c, idx) => constrainedWeights[idx] * (sectorScaleFactor.get(c.sector) ?? 1));

  // v2.2 產業超標釋出權重再分配（預設 true：按反波動率再分配至未超標標的；false：保留為現金）
  const redistributeExcess = config.redistributeSectorExcess ?? true;
  if (config.applySectorScaling && redistributeExcess && cappedSectors.size > 0) {
    const targetTotal = Math.min(100, candidates.length * config.maxWeightPct);
    for (let iter = 0; iter < 5; iter++) {
      const currentTotal = finalWeights.reduce((a, b) => a + b, 0);
      const excess = targetTotal - currentTotal;
      if (excess <= 1e-4) break;

      const curSectorSum = new Map<string, number>();
      candidates.forEach((c, i) => {
        curSectorSum.set(c.sector, (curSectorSum.get(c.sector) ?? 0) + finalWeights[i]);
      });

      const eligibleIndices = candidates
        .map((c, i) => ({ c, i }))
        .filter(
          ({ c, i }) =>
            !cappedSectors.has(c.sector) &&
            finalWeights[i] < config.maxWeightPct - 1e-6 &&
            (curSectorSum.get(c.sector) ?? 0) < sectorCap - 1e-6
        )
        .map(({ i }) => i);

      if (eligibleIndices.length === 0) break;
      const eligInvSum = eligibleIndices.reduce((acc, i) => acc + invVols[i], 0);
      if (eligInvSum <= 0) break;

      let addedAny = false;
      for (const i of eligibleIndices) {
        const c = candidates[i];
        const share = (invVols[i] / eligInvSum) * excess;
        const maxAddByStock = Math.max(0, config.maxWeightPct - finalWeights[i]);
        const maxAddBySector = Math.max(0, sectorCap - (curSectorSum.get(c.sector) ?? 0));
        const delta = Math.min(share, maxAddByStock, maxAddBySector);
        if (delta > 1e-6) {
          finalWeights[i] += delta;
          curSectorSum.set(c.sector, (curSectorSum.get(c.sector) ?? 0) + delta);
          addedAny = true;
        }
      }
      if (!addedAny) break;
    }
  }

  const sectorFinalSums = new Map<string, number>();
  const allocations: SizedAllocation[] = candidates.map((c, idx) => {
    const scale = sectorScaleFactor.get(c.sector) ?? 1;
    const finalWeight = finalWeights[idx];
    sectorFinalSums.set(c.sector, (sectorFinalSums.get(c.sector) ?? 0) + finalWeight);

    const allocatedAmount = Math.round((totalCapital * finalWeight) / 100);
    const safePrice = Number.isFinite(c.price) && c.price > 0 ? c.price : 1;
    const suggestedShares = Math.floor(allocatedAmount / safePrice);
    const twLots = Math.floor(suggestedShares / 1000);
    const twOddShares = suggestedShares % 1000;

    return {
      candidate: c,
      rawInverseVolWeightPct: Number(rawInverseVolWeightsPct[idx].toFixed(2)),
      constrainedWeightPct: Number(constrainedWeights[idx].toFixed(2)),
      finalWeightPct: Number(finalWeight.toFixed(4)),
      allocatedAmount,
      suggestedShares,
      twLots,
      twOddShares,
      isCappedAtMax: cappedFlags[idx] || finalWeight >= config.maxWeightPct - 1e-4,
      isFlooredAtMin: flooredFlags[idx],
      sectorScaledDown: scale < 1,
    };
  });

  const sectorExposures: SectorExposure[] = Array.from(sectorUnscaledSums.entries())
    .map(([sector, unscaled]) => {
      const finalW = sectorFinalSums.get(sector) ?? unscaled;
      return {
        sector,
        unscaledWeightPct: Number(unscaled.toFixed(2)),
        finalWeightPct: Number(finalW.toFixed(2)),
        exceedsCap: unscaled > sectorCap + 1e-6,
        capPct: sectorCap,
      };
    })
    .sort((a, b) => b.finalWeightPct - a.finalWeightPct);

  const totalWeightPct = Number(
    allocations.reduce((acc, a) => acc + a.finalWeightPct, 0).toFixed(4)
  );
  const totalAllocatedAmount = allocations.reduce((acc, a) => acc + a.allocatedAmount, 0);
  const cashReservePct = Number(Math.max(0, 100 - totalWeightPct).toFixed(2));

  return {
    allocations,
    sectorExposures,
    totalWeightPct,
    totalAllocatedAmount,
    cashReservePct,
    riskBudgetCashBufferPct: 0,
    warnings,
  };
}

export interface AssetClassMixRow {
  bucket: 'bondEtf' | 'marketFactorEtf' | 'highDivEtf' | 'individualStock';
  label: string;
  actualPct: number;
  targetPct: number;
  diffPct: number;
  status: 'OK' | 'UNDERWEIGHT' | 'OVERWEIGHT';
}

export function evaluateAssetClassMix(
  items: { valuationProfile: ValuationProfile; weightPct: number }[],
  targets: {
    bondEtfPct: number;
    marketFactorEtfPct: number;
    highDivEtfPct: number;
    individualStockPct: number;
  }
): AssetClassMixRow[] {
  const sums = {
    bondEtf: 0,
    marketFactorEtf: 0,
    highDivEtf: 0,
    individualStock: 0,
  };

  for (const it of items) {
    const w = Number.isFinite(it.weightPct) ? it.weightPct : 0;
    if (it.valuationProfile === 'etf_bond') sums.bondEtf += w;
    else if (it.valuationProfile === 'etf_market_factor') sums.marketFactorEtf += w;
    else if (it.valuationProfile === 'etf_high_dividend') sums.highDivEtf += w;
    else sums.individualStock += w;
  }

  const rows: {
    bucket: AssetClassMixRow['bucket'];
    label: string;
    actual: number;
    target: number;
  }[] = [
    { bucket: 'bondEtf', label: '債券型 ETF（防禦與鎖息）', actual: sums.bondEtf, target: targets.bondEtfPct },
    { bucket: 'marketFactorEtf', label: '市值／因子型 ETF（複利核心）', actual: sums.marketFactorEtf, target: targets.marketFactorEtfPct },
    { bucket: 'highDivEtf', label: '高股息 ETF（現金流核心）', actual: sums.highDivEtf, target: targets.highDivEtfPct },
    { bucket: 'individualStock', label: '台股精選個股（超額報酬）', actual: sums.individualStock, target: targets.individualStockPct },
  ];

  return rows.map((r) => {
    const actualPct = Number(r.actual.toFixed(1));
    const diffPct = Number((actualPct - r.target).toFixed(1));
    const status =
      Math.abs(diffPct) <= 6 ? 'OK' : diffPct < -6 ? 'UNDERWEIGHT' : 'OVERWEIGHT';
    return {
      bucket: r.bucket,
      label: r.label,
      actualPct,
      targetPct: r.target,
      diffPct,
      status,
    };
  });
}
