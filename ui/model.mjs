export const frequencies = Object.freeze([30, 60, 180, 450, 800, 1000, 1500, 3000, 4000, 6000, 8000, 15000]);
export const frequencyRange = Object.freeze([20, 20000]);
export const modes = Object.freeze({
  off: { label: '原声场', description: '保留原有的立体声混音' },
  wide: { label: '宽声场', description: '展开两侧，保留中央直达声' },
  front: { label: '前方空间', description: '模拟前方音箱和短促的房间反射' },
  custom: { label: '参考声场', description: '按参考音频解析出的宽度和早期反射' },
});
const balanceFrequencies = Object.freeze([250, 500, 1000, 2000, 4000, 8000]);
export const maxBalanceGain = 12;

export function bounded(value, min, max, fallback) {
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

export const neutralEQ = () => frequencies.map((hz) => ({ hz, gain: 0, q: 2 }));
export const eqChoice = (band, gain) => ({ hz: band.hz, gain, q: band.hz === 30 && gain === 5 ? 1 : 2 });

export function normalizeEQ(bands) {
  const source = Array.isArray(bands) ? bands : [];
  return frequencies.map((hz) => {
    const band = source.find((item) => Math.round(Number(item?.hz)) === hz);
    return {
      hz,
      gain: bounded(band?.gain, -15, 10, 0),
      q: bounded(band?.q, 0.3, 6, 2),
    };
  });
}

function defaultProfiles() {
  return [
    {
      id: 'dao2',
      name: '大奥2',
      eq: frequencies.map((hz) => ({
        hz,
        gain: ({ 30: -1.2, 60: -0.8, 180: 1.3, 450: 1.9 })[hz] ?? 0,
        q: 2,
      })),
      mode: 'custom',
      amount: 0.25,
      spatial: {
        width: -0.2163076487,
        room: 0.2546505211,
        itdMs: 0.0020833333,
        ild: [-0.6330860794, -1.1444025532, -0.8121986611],
        reflectionDelayMs: 16.9604166667,
        reflectionGain: 0,
        crossfeed: 0.5768203965,
        crossfeedDelayMs: 0.33,
        headShadowHz: 2200,
        sideGainDb: -0.4326152974,
        hrtf: {
          enabled: true,
          preset: 'sadie-ii-d1-ku100',
          name: 'SADIE II KU100',
          azimuthDeg: 30,
          elevationDeg: 0,
          mix: 0.85,
        },
      },
    },
  ];
}

export function normalizeSettings(input = {}) {
  if (!input || typeof input !== 'object') input = {};
  const seen = new Set();
  const source = Array.isArray(input.profiles) ? input.profiles : [];
  const profiles = [];
  for (const profile of source) {
    if (profiles.length >= 100) break;
    const id = typeof profile?.id === 'string' ? profile.id.slice(0, 80) : '';
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const hrtfPreset = typeof profile.spatial?.hrtf?.preset === 'string' ? profile.spatial.hrtf.preset : '';
    profiles.push({
      id,
      name: typeof profile.name === 'string' ? profile.name.trim().slice(0, 40) || '未命名方案' : '未命名方案',
      eq: normalizeEQ(profile.eq),
      mode: Object.hasOwn(modes, profile.mode) ? profile.mode : 'off',
      amount: bounded(profile.amount, 0, 1, 0.55),
      spatial: {
        width: bounded(profile.spatial?.width, -1, 1, 0),
        room: bounded(profile.spatial?.room, 0, 1, 0),
        itdMs: bounded(profile.spatial?.itdMs, -1, 1, 0),
        ild: [0, 1, 2].map((index) => bounded(profile.spatial?.ild?.[index], -6, 6, 0)),
        reflectionDelayMs: bounded(profile.spatial?.reflectionDelayMs, 0.5, 30, 6.4),
        reflectionGain: bounded(profile.spatial?.reflectionGain, 0, 0.35, 0),
        crossfeed: bounded(profile.spatial?.crossfeed, 0, 1, 0.12),
        crossfeedDelayMs: bounded(profile.spatial?.crossfeedDelayMs, 0.1, 1.5, 0.33),
        headShadowHz: bounded(profile.spatial?.headShadowHz, 800, 6000, 2200),
        sideGainDb: bounded(profile.spatial?.sideGainDb, -6, 6, 0),
        hrtf: {
          enabled: profile.spatial?.hrtf?.enabled === true,
          preset: hrtfPreset,
          path: hrtfPreset ? '' : (typeof profile.spatial?.hrtf?.path === 'string' ? profile.spatial.hrtf.path : ''),
          name: typeof profile.spatial?.hrtf?.name === 'string' ? profile.spatial.hrtf.name : '',
          azimuthDeg: bounded(profile.spatial?.hrtf?.azimuthDeg, 0, 90, 30),
          elevationDeg: bounded(profile.spatial?.hrtf?.elevationDeg, -45, 90, 0),
          mix: bounded(profile.spatial?.hrtf?.mix, 0, 1, 0.85),
          compensation: normalizeEQ(profile.spatial?.hrtf?.compensation),
        },
      },
    });
  }
  if (!profiles.length) profiles.push(...defaultProfiles());
  const oldBalance = Array.isArray(input.balance) ? input.balance : [];
  const balance = input.balanceVersion >= 4 && oldBalance.length >= 6
    ? oldBalance : [oldBalance[0], 0, oldBalance[1], 0, oldBalance[2], 0];
  const hearing = input.hearingVersion >= 2 ? input.hearing : frequencies.map(() => 0);
  const oldHearingByEar = Array.isArray(input.hearingByEar) ? input.hearingByEar : [];
  const hearingByEar = [0, 1].map((ear) => {
    const values = Array.isArray(oldHearingByEar[ear]) ? oldHearingByEar[ear] : [];
    const source = input.hearingVersion >= 4 && values.length >= 6
      ? values : [values[0], 0, values[1], 0, values[2], 0];
    return balanceFrequencies.map((_, index) => bounded(source[index], -144, 144, 0));
  });
  return {
    onboarded: input.onboarded === true,
    active: profiles.some((profile) => profile.id === input.active) ? input.active : profiles[0].id,
    profiles,
    balanceVersion: 4,
    hearingVersion: 4,
    balance: balanceFrequencies.map((_, index) => bounded(balance?.[index], -144, 144, 0)),
    balanceOverrides: balanceFrequencies.map((_, index) =>
      bounded(input.balanceOverrides?.[index], -maxBalanceGain, maxBalanceGain, null)),
    hearing: frequencies.map((_, index) => bounded(hearing?.[index], -144, 144, 0)),
    hearingByEar,
    volume: bounded(input.volume, 0, 1, 0.55),
    systemEnabled: input.systemEnabled === true,
    eqVersion: 2,
  };
}
