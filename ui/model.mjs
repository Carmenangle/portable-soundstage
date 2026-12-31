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

const bundledProfiles = [
  {
    "id": "dao2",
    "name": "大奥2",
    "eq": [
      {
        "hz": 30,
        "gain": -1.2,
        "q": 2
      },
      {
        "hz": 60,
        "gain": -0.8,
        "q": 2
      },
      {
        "hz": 180,
        "gain": 1.3,
        "q": 2
      },
      {
        "hz": 450,
        "gain": 1.9,
        "q": 2
      },
      {
        "hz": 800,
        "gain": 0,
        "q": 2
      },
      {
        "hz": 1000,
        "gain": 0,
        "q": 2
      },
      {
        "hz": 1500,
        "gain": 0,
        "q": 2
      },
      {
        "hz": 3000,
        "gain": 0,
        "q": 2
      },
      {
        "hz": 4000,
        "gain": 0,
        "q": 2
      },
      {
        "hz": 6000,
        "gain": 0,
        "q": 2
      },
      {
        "hz": 8000,
        "gain": 0,
        "q": 2
      },
      {
        "hz": 15000,
        "gain": 0,
        "q": 2
      }
    ],
    "mode": "custom",
    "amount": 0.25,
    "spatial": {
      "width": -0.2163076486887363,
      "room": 0.25465052107447184,
      "itdMs": 0.002083333333333334,
      "ild": [
        -0.6330860793556787,
        -1.1444025532295319,
        -0.8121986611227425
      ],
      "reflectionDelayMs": 16.960416666666664,
      "reflectionGain": 0,
      "crossfeed": 0.5768203965032969,
      "crossfeedDelayMs": 0.33,
      "headShadowHz": 2200,
      "sideGainDb": -0.4326152973774726,
      "hrtf": {
        "enabled": true,
        "preset": "sadie-ii-d1-ku100",
        "path": "",
        "name": "SADIE II KU100",
        "azimuthDeg": 30,
        "elevationDeg": 0,
        "mix": 0.85,
        "compensation": [
          {
            "hz": 30,
            "gain": -0.15,
            "q": 0.7
          },
          {
            "hz": 60,
            "gain": -0.12,
            "q": 0.7
          },
          {
            "hz": 180,
            "gain": -0.06,
            "q": 0.7
          },
          {
            "hz": 450,
            "gain": 0.14,
            "q": 0.7
          },
          {
            "hz": 800,
            "gain": 0.97,
            "q": 0.7
          },
          {
            "hz": 1000,
            "gain": 0.18,
            "q": 0.7
          },
          {
            "hz": 1500,
            "gain": -0.14,
            "q": 0.7
          },
          {
            "hz": 3000,
            "gain": -1.09,
            "q": 0.7
          },
          {
            "hz": 4000,
            "gain": -1.35,
            "q": 0.7
          },
          {
            "hz": 6000,
            "gain": -0.2,
            "q": 0.7
          },
          {
            "hz": 8000,
            "gain": 1.77,
            "q": 0.7
          },
          {
            "hz": 15000,
            "gain": -0.89,
            "q": 0.7
          }
        ]
      }
    }
  },
  {
    "id": "dao1",
    "name": "大奥1",
    "eq": [
      {
        "hz": 30,
        "gain": -1.3,
        "q": 2
      },
      {
        "hz": 60,
        "gain": -2.1,
        "q": 2
      },
      {
        "hz": 180,
        "gain": -0.5,
        "q": 2
      },
      {
        "hz": 450,
        "gain": 0,
        "q": 2
      },
      {
        "hz": 800,
        "gain": 0.1,
        "q": 2
      },
      {
        "hz": 1000,
        "gain": 0.9,
        "q": 2
      },
      {
        "hz": 1500,
        "gain": 0,
        "q": 2
      },
      {
        "hz": 3000,
        "gain": 0,
        "q": 2
      },
      {
        "hz": 4000,
        "gain": 0,
        "q": 2
      },
      {
        "hz": 6000,
        "gain": 0,
        "q": 2
      },
      {
        "hz": 8000,
        "gain": 0,
        "q": 2
      },
      {
        "hz": 15000,
        "gain": 0,
        "q": 2
      }
    ],
    "mode": "custom",
    "amount": 0.16,
    "spatial": {
      "width": 0.15854738035365057,
      "room": 0,
      "itdMs": 0,
      "ild": [
        0,
        0,
        0
      ],
      "reflectionDelayMs": 16.377604166666668,
      "reflectionGain": 0.030854295658340747,
      "crossfeed": 0,
      "crossfeedDelayMs": 0.33,
      "headShadowHz": 2200,
      "sideGainDb": 0,
      "hrtf": {
        "enabled": true,
        "preset": "sadie-ii-d2-kemar",
        "path": "",
        "name": "SADIE II KEMAR",
        "azimuthDeg": 30,
        "elevationDeg": 0,
        "mix": 0.85,
        "compensation": [
          {
            "hz": 30,
            "gain": 0.02,
            "q": 0.7
          },
          {
            "hz": 60,
            "gain": 0.07,
            "q": 0.7
          },
          {
            "hz": 180,
            "gain": 0.14,
            "q": 0.7
          },
          {
            "hz": 450,
            "gain": -0.1,
            "q": 0.7
          },
          {
            "hz": 800,
            "gain": 0.66,
            "q": 0.7
          },
          {
            "hz": 1000,
            "gain": 0.1,
            "q": 0.7
          },
          {
            "hz": 1500,
            "gain": 1.21,
            "q": 0.7
          },
          {
            "hz": 3000,
            "gain": -1.26,
            "q": 0.7
          },
          {
            "hz": 4000,
            "gain": -0.39,
            "q": 0.7
          },
          {
            "hz": 6000,
            "gain": -0.2,
            "q": 0.7
          },
          {
            "hz": 8000,
            "gain": -0.33,
            "q": 0.7
          },
          {
            "hz": 15000,
            "gain": -0.26,
            "q": 0.7
          }
        ]
      }
    }
  },
  {
    "id": "hd800",
    "name": "森海HD800",
    "eq": [
      {
        "hz": 30,
        "gain": 4.8,
        "q": 1
      },
      {
        "hz": 60,
        "gain": 4.3,
        "q": 2
      },
      {
        "hz": 180,
        "gain": 4,
        "q": 2
      },
      {
        "hz": 450,
        "gain": 3.2,
        "q": 2
      },
      {
        "hz": 800,
        "gain": 3,
        "q": 2
      },
      {
        "hz": 1000,
        "gain": 2,
        "q": 2
      },
      {
        "hz": 1500,
        "gain": 0.9,
        "q": 2
      },
      {
        "hz": 3000,
        "gain": 0,
        "q": 2
      },
      {
        "hz": 4000,
        "gain": 2.2,
        "q": 2
      },
      {
        "hz": 6000,
        "gain": 0,
        "q": 2
      },
      {
        "hz": 8000,
        "gain": 0,
        "q": 2
      },
      {
        "hz": 15000,
        "gain": 0,
        "q": 2
      }
    ],
    "mode": "custom",
    "amount": 0.08,
    "spatial": {
      "width": 0.06013435673552758,
      "room": 0.07649217196505953,
      "itdMs": 0,
      "ild": [
        0,
        0,
        0
      ],
      "reflectionDelayMs": 16.93333333333333,
      "reflectionGain": 0.023861865691015338,
      "crossfeed": 0,
      "crossfeedDelayMs": 0.33,
      "headShadowHz": 2200,
      "sideGainDb": 0,
      "hrtf": {
        "enabled": true,
        "preset": "sadie-ii-d1-ku100",
        "path": "",
        "name": "SADIE II KU100",
        "azimuthDeg": 30,
        "elevationDeg": 0,
        "mix": 0.85,
        "compensation": [
          {
            "hz": 30,
            "gain": -0.15,
            "q": 0.7
          },
          {
            "hz": 60,
            "gain": -0.12,
            "q": 0.7
          },
          {
            "hz": 180,
            "gain": -0.06,
            "q": 0.7
          },
          {
            "hz": 450,
            "gain": 0.14,
            "q": 0.7
          },
          {
            "hz": 800,
            "gain": 0.97,
            "q": 0.7
          },
          {
            "hz": 1000,
            "gain": 0.18,
            "q": 0.7
          },
          {
            "hz": 1500,
            "gain": -0.14,
            "q": 0.7
          },
          {
            "hz": 3000,
            "gain": -1.09,
            "q": 0.7
          },
          {
            "hz": 4000,
            "gain": -1.35,
            "q": 0.7
          },
          {
            "hz": 6000,
            "gain": -0.2,
            "q": 0.7
          },
          {
            "hz": 8000,
            "gain": 1.77,
            "q": 0.7
          },
          {
            "hz": 15000,
            "gain": -0.89,
            "q": 0.7
          }
        ]
      }
    }
  },
  {
    "id": "focal-bathys",
    "name": "劲浪Focal Bathys",
    "eq": [
      {
        "hz": 30,
        "gain": 4,
        "q": 1
      },
      {
        "hz": 60,
        "gain": 3.6,
        "q": 2
      },
      {
        "hz": 180,
        "gain": 1.7,
        "q": 2
      },
      {
        "hz": 450,
        "gain": 0.9,
        "q": 2
      },
      {
        "hz": 800,
        "gain": 0,
        "q": 2
      },
      {
        "hz": 1000,
        "gain": 1.1,
        "q": 2
      },
      {
        "hz": 1500,
        "gain": 0,
        "q": 2
      },
      {
        "hz": 3000,
        "gain": 0,
        "q": 2
      },
      {
        "hz": 4000,
        "gain": 0,
        "q": 2
      },
      {
        "hz": 6000,
        "gain": 0,
        "q": 2
      },
      {
        "hz": 8000,
        "gain": 0,
        "q": 2
      },
      {
        "hz": 15000,
        "gain": 0,
        "q": 2
      }
    ],
    "mode": "custom",
    "amount": 0.18,
    "spatial": {
      "width": -0.18217107362267893,
      "room": 0.14553321342559644,
      "itdMs": 0,
      "ild": [
        0,
        0,
        0
      ],
      "reflectionDelayMs": 17.4765625,
      "reflectionGain": 0.02273933155183311,
      "crossfeed": 0.4857895296604771,
      "crossfeedDelayMs": 0.33,
      "headShadowHz": 2200,
      "sideGainDb": 0,
      "hrtf": {
        "enabled": true,
        "preset": "sadie-ii-d2-kemar",
        "path": "",
        "name": "SADIE II KEMAR",
        "azimuthDeg": 30,
        "elevationDeg": 0,
        "mix": 0.85,
        "compensation": [
          {
            "hz": 30,
            "gain": 0.02,
            "q": 0.7
          },
          {
            "hz": 60,
            "gain": 0.07,
            "q": 0.7
          },
          {
            "hz": 180,
            "gain": 0.14,
            "q": 0.7
          },
          {
            "hz": 450,
            "gain": -0.1,
            "q": 0.7
          },
          {
            "hz": 800,
            "gain": 0.66,
            "q": 0.7
          },
          {
            "hz": 1000,
            "gain": 0.1,
            "q": 0.7
          },
          {
            "hz": 1500,
            "gain": 1.21,
            "q": 0.7
          },
          {
            "hz": 3000,
            "gain": -1.26,
            "q": 0.7
          },
          {
            "hz": 4000,
            "gain": -0.39,
            "q": 0.7
          },
          {
            "hz": 6000,
            "gain": -0.2,
            "q": 0.7
          },
          {
            "hz": 8000,
            "gain": -0.33,
            "q": 0.7
          },
          {
            "hz": 15000,
            "gain": -0.26,
            "q": 0.7
          }
        ]
      }
    }
  },
  {
    "id": "hd800s",
    "name": "森海旗舰HD800S",
    "eq": [
      {
        "hz": 30,
        "gain": -0.2,
        "q": 2
      },
      {
        "hz": 60,
        "gain": -0.5,
        "q": 2
      },
      {
        "hz": 180,
        "gain": 2,
        "q": 2
      },
      {
        "hz": 450,
        "gain": 2.2,
        "q": 2
      },
      {
        "hz": 800,
        "gain": 0.8,
        "q": 2
      },
      {
        "hz": 1000,
        "gain": 0.5,
        "q": 2
      },
      {
        "hz": 1500,
        "gain": -0.4,
        "q": 2
      },
      {
        "hz": 3000,
        "gain": 0,
        "q": 2
      },
      {
        "hz": 4000,
        "gain": 0,
        "q": 2
      },
      {
        "hz": 6000,
        "gain": 0,
        "q": 2
      },
      {
        "hz": 8000,
        "gain": 0,
        "q": 2
      },
      {
        "hz": 15000,
        "gain": 0,
        "q": 2
      }
    ],
    "mode": "custom",
    "amount": 0.67,
    "spatial": {
      "width": 0.6731912813185263,
      "room": 0,
      "itdMs": 0,
      "ild": [
        0,
        0,
        0
      ],
      "reflectionDelayMs": 16.27916666666667,
      "reflectionGain": 0.017596966730753394,
      "crossfeed": 0,
      "crossfeedDelayMs": 0.33,
      "headShadowHz": 2200,
      "sideGainDb": 0,
      "hrtf": {
        "enabled": true,
        "preset": "sadie-ii-d1-ku100",
        "path": "",
        "name": "SADIE II KU100",
        "azimuthDeg": 30,
        "elevationDeg": 0,
        "mix": 0.85,
        "compensation": [
          {
            "hz": 30,
            "gain": -0.15,
            "q": 0.7
          },
          {
            "hz": 60,
            "gain": -0.12,
            "q": 0.7
          },
          {
            "hz": 180,
            "gain": -0.06,
            "q": 0.7
          },
          {
            "hz": 450,
            "gain": 0.14,
            "q": 0.7
          },
          {
            "hz": 800,
            "gain": 0.97,
            "q": 0.7
          },
          {
            "hz": 1000,
            "gain": 0.18,
            "q": 0.7
          },
          {
            "hz": 1500,
            "gain": -0.14,
            "q": 0.7
          },
          {
            "hz": 3000,
            "gain": -1.09,
            "q": 0.7
          },
          {
            "hz": 4000,
            "gain": -1.35,
            "q": 0.7
          },
          {
            "hz": 6000,
            "gain": -0.2,
            "q": 0.7
          },
          {
            "hz": 8000,
            "gain": 1.77,
            "q": 0.7
          },
          {
            "hz": 15000,
            "gain": -0.89,
            "q": 0.7
          }
        ]
      }
    }
  },
  {
    "id": "original",
    "name": "原声",
    "eq": [
      {
        "hz": 30,
        "gain": -0.8,
        "q": 2
      },
      {
        "hz": 60,
        "gain": 0,
        "q": 2
      },
      {
        "hz": 180,
        "gain": -0.2,
        "q": 2
      },
      {
        "hz": 450,
        "gain": 0.1,
        "q": 2
      },
      {
        "hz": 800,
        "gain": 0,
        "q": 2
      },
      {
        "hz": 1000,
        "gain": 0,
        "q": 2
      },
      {
        "hz": 1500,
        "gain": 0,
        "q": 2
      },
      {
        "hz": 3000,
        "gain": 0,
        "q": 2
      },
      {
        "hz": 4000,
        "gain": 0,
        "q": 2
      },
      {
        "hz": 6000,
        "gain": 0,
        "q": 2
      },
      {
        "hz": 8000,
        "gain": 0,
        "q": 2
      },
      {
        "hz": 15000,
        "gain": 0,
        "q": 2
      }
    ],
    "mode": "custom",
    "amount": 0,
    "spatial": {
      "width": 0,
      "room": 0.6648652330049076,
      "itdMs": -0.00512152777777777,
      "ild": [
        -0.3146217273391983,
        -1.0483666137762004,
        -1.175212492730693
      ],
      "reflectionDelayMs": 17.40616319444444,
      "reflectionGain": 0,
      "crossfeed": 0.12,
      "crossfeedDelayMs": 0.33,
      "headShadowHz": 2200,
      "sideGainDb": 0,
      "hrtf": {
        "enabled": false,
        "preset": "",
        "path": "",
        "name": "",
        "azimuthDeg": 30,
        "elevationDeg": 0,
        "mix": 0.85,
        "compensation": [
          {
            "hz": 30,
            "gain": 0,
            "q": 2
          },
          {
            "hz": 60,
            "gain": 0,
            "q": 2
          },
          {
            "hz": 180,
            "gain": 0,
            "q": 2
          },
          {
            "hz": 450,
            "gain": 0,
            "q": 2
          },
          {
            "hz": 800,
            "gain": 0,
            "q": 2
          },
          {
            "hz": 1000,
            "gain": 0,
            "q": 2
          },
          {
            "hz": 1500,
            "gain": 0,
            "q": 2
          },
          {
            "hz": 3000,
            "gain": 0,
            "q": 2
          },
          {
            "hz": 4000,
            "gain": 0,
            "q": 2
          },
          {
            "hz": 6000,
            "gain": 0,
            "q": 2
          },
          {
            "hz": 8000,
            "gain": 0,
            "q": 2
          },
          {
            "hz": 15000,
            "gain": 0,
            "q": 2
          }
        ]
      }
    }
  }
];

function defaultProfiles() {
  return structuredClone(bundledProfiles);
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
  else if (!(Number(input.presetPackVersion) >= 2)) {
    for (const bundled of defaultProfiles()) {
      if (!profiles.some((profile) => profile.name === bundled.name)) profiles.push(structuredClone(bundled));
    }
  }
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
    presetPackVersion: 2,
  };
}
