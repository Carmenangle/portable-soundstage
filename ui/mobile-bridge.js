(function installMobileBridge() {
  if (window.desktop) return;

  window.mobileSoundstage = true;
  const fileStore = new Map();
  const sofaStore = new Map();
  let nextFileId = 1;

  function rememberFile(file) {
    const token = `mobile-file:${nextFileId++}`;
    fileStore.set(token, file);
    return token;
  }

  function fileTitle(file) {
    return file.name.replace(/\.[^.]+$/u, '') || '未命名音频';
  }

  function fileKey(title) {
    return title.normalize('NFKC').toLocaleLowerCase()
      .replace(/[([{【（].*?[)\]}】）]/gu, ' ')
      .replace(/云视听音频|参考音源|普通音源|original|audio/gu, '')
      .replace(/[^\p{L}\p{N}]+/gu, '');
  }

  function trackFromFile(file) {
    const token = rememberFile(file);
    return {
      title: fileTitle(file),
      key: fileKey(fileTitle(file)),
      url: URL.createObjectURL(file),
      token,
    };
  }

  function chooseFile(accept) {
    return new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = accept;
      input.style.display = 'none';
      input.onchange = () => {
        const file = input.files?.[0] || null;
        input.remove();
        resolve(file);
      };
      document.body.append(input);
      input.click();
    });
  }

  async function chooseAudio() {
    if (window.AndroidSoundstage?.pickAudio) {
      const requestId = `pick-${nextFileId++}`;
      const result = await new Promise((resolve) => {
        const timeout = setTimeout(() => {
          delete window.__mobilePickers[requestId];
          resolve(null);
        }, 120000);
        window.__mobilePickers[requestId] = (url, name) => {
          clearTimeout(timeout);
          delete window.__mobilePickers[requestId];
          resolve(url && name ? { name, url } : null);
        };
        window.AndroidSoundstage.pickAudio(requestId);
      });
      return result;
    }
    return chooseFile('audio/*,video/mp4,.wav,.flac,.mp3,.m4a,.aac,.ogg,.opus');
  }

  window.__mobilePickers = {};
  window.__mobilePickResult = (requestId, url, name) => window.__mobilePickers[requestId]?.(url, name);
  window.__mobileBinaryPickers = {};
  window.__mobileBinaryResult = (requestId, token, name) => window.__mobileBinaryPickers[requestId]?.(token, name);
  window.__mobileArchivePickers = {};
  window.__mobileArchiveResult = (requestId, files, error) => window.__mobileArchivePickers[requestId]?.(files, error);

  const presets = {
    'sadie-ii-d1-ku100': ['assets/hrtf/ku100.json', 'SADIE II KU100'],
    'sadie-ii-d2-kemar': ['assets/hrtf/kemar.json', 'SADIE II KEMAR'],
    generic: ['assets/hrtf/generic.json', '内置通用 HRTF'],
  };

  const mobileProfiles = [
    {
      "id": "mobile-dao2",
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
      "id": "mobile-dao1",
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
      "id": "mobile-hd800",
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
      "id": "mobile-focal-bathys",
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
      "id": "mobile-hd800s",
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
      "id": "mobile-original",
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

  const mobileDefaults = {
    onboarded: true,
    active: 'mobile-dao2',
    profiles: mobileProfiles,
    balanceVersion: 4,
    hearingVersion: 4,
    balance: [0, 0, 0, 0, 0, 0],
    balanceOverrides: [null, null, null, null, null, null],
    hearing: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    hearingByEar: [[0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0]],
    volume: 1,
    systemEnabled: false,
    eqVersion: 2,
  };

  async function loadBundledHrtf(filename, azimuth = 30) {
    const presetName = filename.includes('kemar') ? 'kemar' : filename.includes('generic') ? 'generic' : 'ku100';
    const data = window.__mobileHrtfData?.[presetName];
    if (!data) throw new Error('内置 HRTF 数据无法读取');
    const angles = data.angles || {};
    const requested = Number(azimuth);
    const angle = Object.keys(angles).map(Number).sort((a, b) => Math.abs(a - requested) - Math.abs(b - requested))[0];
    const selected = angles[String(angle)];
    if (!selected?.impulses?.length) throw new Error('内置 HRTF 数据不完整');
    return {
      sampleRate: data.sampleRate || 48000,
      azimuth: angle,
      elevation: selected.elevation || 0,
      leftDirection: selected.leftDirection,
      rightDirection: selected.rightDirection,
      impulses: selected.impulses.map((values) => Float32Array.from(values)),
    };
  }

  function finite(value, fallback = 0) {
    return Number.isFinite(Number(value)) ? Number(value) : fallback;
  }

  function wrapDegrees(value) {
    let result = finite(value);
    while (result > 180) result -= 360;
    while (result < -180) result += 360;
    return result;
  }

  function nearestPosition(positions, azimuth, elevation) {
    let selected = 0;
    let score = Infinity;
    positions.forEach((position, index) => {
      const azimuthDistance = Math.abs(wrapDegrees(position.azimuth - azimuth));
      const elevationDistance = Math.abs(position.elevation - elevation);
      const candidate = azimuthDistance ** 2 + (elevationDistance * 1.5) ** 2;
      if (candidate < score) { score = candidate; selected = index; }
    });
    return selected;
  }

  function trimImpulse(values, maxLength = 1024) {
    const input = Array.from(values || [], (value) => finite(value));
    let peak = 0;
    input.forEach((value) => { peak = Math.max(peak, Math.abs(value)); });
    if (!peak) return new Array(Math.min(maxLength, Math.max(64, input.length))).fill(0);
    const threshold = peak * 0.001;
    let lastActive = Math.min(input.length, 128);
    let quiet = 0;
    for (let index = 0; index < Math.min(input.length, maxLength); index++) {
      if (Math.abs(input[index]) >= threshold) { lastActive = index + 1; quiet = 0; }
      else if (++quiet < 64) lastActive = index + 1;
    }
    return input.slice(0, Math.min(maxLength, Math.max(64, lastActive)));
  }

  function normalizeImpulse(paths) {
    const normalized = paths.map((path) => path.slice());
    for (const [nearIndex, farIndex] of [[0, 1], [2, 3]]) {
      let energy = 0;
      let peak = 0;
      for (const index of [nearIndex, farIndex]) for (const value of normalized[index]) {
        energy += value * value;
        peak = Math.max(peak, Math.abs(value));
      }
      let gain = energy > 1e-10 ? Math.sqrt(1.6 / energy) : 1;
      if (peak * gain > 0.95) gain = 0.95 / peak;
      for (const index of [nearIndex, farIndex]) normalized[index] = normalized[index].map((value) => value * gain);
    }
    return normalized;
  }

  function parseSofaBuffer(buffer, name) {
    if (!window.hdf5?.File) throw new Error('手机端 SOFA 解析器未加载');
    const file = new window.hdf5.File(buffer, name);
    const ir = file.get('Data.IR');
    const positions = file.get('SourcePosition');
    const sampling = file.get('Data.SamplingRate');
    if (!ir?.shape || ir.shape.length !== 3 || ir.shape[1] < 2 || !positions?.shape || positions.shape.length !== 2
      || positions.shape[0] !== ir.shape[0] || positions.shape[1] < 2) {
      throw new Error('SOFA 文件缺少双耳 Data.IR 或 SourcePosition 数据。');
    }
    const [measurements, receivers, samples] = ir.shape.map((value) => Math.round(value));
    const sourcePosition = Array.from(positions.value || [], (value) => finite(value));
    const sourceStride = positions.shape[1];
    const directions = Array.from({ length: measurements }, (_, index) => ({
      azimuth: wrapDegrees(sourcePosition[index * sourceStride]),
      elevation: finite(sourcePosition[index * sourceStride + 1]),
      distance: finite(sourcePosition[index * sourceStride + 2]),
    }));
    return { sampleRate: finite(sampling?.value?.[0], 48000), measurements, receivers, samples, values: ir.value, directions };
  }

  function loadParsedSofa(parsed, azimuth = 30, elevation = 0) {
    if (!parsed) throw new Error('SOFA 文件缓存已失效，请重新导入');
    const angle = Math.min(90, Math.max(0, finite(azimuth, 30)));
    const leftMeasurement = nearestPosition(parsed.directions, -angle, elevation);
    const rightMeasurement = nearestPosition(parsed.directions, angle, elevation);
    const getPath = (measurement, receiver) => {
      const start = (measurement * parsed.receivers + receiver) * parsed.samples;
      return trimImpulse(parsed.values.slice(start, start + parsed.samples));
    };
    const paths = [getPath(leftMeasurement, 0), getPath(leftMeasurement, 1), getPath(rightMeasurement, 0), getPath(rightMeasurement, 1)];
    const length = Math.max(...paths.map((path) => path.length));
    const impulses = normalizeImpulse(paths.map((path) => [...path, ...new Array(length - path.length).fill(0)]));
    return { sampleRate: parsed.sampleRate, azimuth: angle, elevation, leftDirection: parsed.directions[leftMeasurement], rightDirection: parsed.directions[rightMeasurement], impulses };
  }

  async function chooseBinary() {
    if (!window.AndroidSoundstage?.pickHrtf) throw new Error('手机端文件选择接口不可用');
    const requestId = `binary-${nextFileId++}`;
    const result = await new Promise((resolve) => {
      const timeout = setTimeout(() => { delete window.__mobileBinaryPickers[requestId]; resolve(null); }, 120000);
      window.__mobileBinaryPickers[requestId] = (token, name) => {
        clearTimeout(timeout);
        delete window.__mobileBinaryPickers[requestId];
        resolve(token && name ? { token, name } : null);
      };
      window.AndroidSoundstage.pickHrtf(requestId);
    });
    if (!result) return null;
    const encoded = window.AndroidSoundstage.readBinary(result.token);
    if (!encoded) throw new Error('无法读取文件内容');
    const binary = atob(encoded);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
    return { ...result, bytes: bytes.buffer };
  }

  async function chooseArchive() {
    if (!window.AndroidSoundstage?.pickArchive) throw new Error('手机端压缩包接口不可用');
    const requestId = `archive-${nextFileId++}`;
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => { delete window.__mobileArchivePickers[requestId]; reject(new Error('选择压缩包超时')); }, 120000);
      window.__mobileArchivePickers[requestId] = (files, error) => {
        clearTimeout(timeout);
        delete window.__mobileArchivePickers[requestId];
        if (error) reject(new Error(error));
        else resolve(files || []);
      };
      window.AndroidSoundstage.pickArchive(requestId);
    });
  }

  function mobileTrack(file) {
    const title = file.name.replace(/\.[^.]+$/u, '');
    return { title, key: fileKey(title), url: file.url };
  }

  async function loadMobileSofa(token, azimuth, elevation) {
    let entry = sofaStore.get(token);
    if (!entry?.parsed) {
      const parts = token.slice('mobile-sofa:'.length).split(':');
      const binaryToken = decodeURIComponent(parts.shift() || '');
      const name = decodeURIComponent(parts.join(':') || 'custom.sofa');
      const encoded = window.AndroidSoundstage?.readBinary(binaryToken);
      if (!encoded) throw new Error('保存的 SOFA 文件无法读取，请重新导入');
      const binary = atob(encoded);
      const bytes = new Uint8Array(binary.length);
      for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
      entry = { parsed: parseSofaBuffer(bytes.buffer, name), name };
      sofaStore.set(token, entry);
    }
    return loadParsedSofa(entry.parsed, azimuth, elevation);
  }

  window.desktop = {
    loadSettings: async () => {
      try { return JSON.parse(localStorage.getItem('portable-soundstage-settings') || 'null') || structuredClone(mobileDefaults); } catch { return structuredClone(mobileDefaults); }
    },
    saveSettings: async (settings) => {
      localStorage.setItem('portable-soundstage-settings', JSON.stringify(settings));
    },
    listSampleTracks: async () => [],
    openMusic: async () => {
      const file = await chooseAudio();
      return file ? { title: file.name ? fileTitle(file) : file.name, url: file.url || URL.createObjectURL(file) } : null;
    },
    openCompare: async () => {
      const file = await chooseAudio();
      return file?.url ? { title: fileTitle({ name: file.name }), key: fileKey(fileTitle({ name: file.name })), url: file.url } : file ? trackFromFile(file) : null;
    },
    registerCompareFile: async (role, token) => {
      const file = fileStore.get(token);
      return file ? trackFromFile(file) : null;
    },
    getDroppedFilePath: (file) => file ? rememberFile(file) : '',
    importCompareZip: async () => (await chooseArchive()).map(mobileTrack),
    importCompareZipFile: async () => (await chooseArchive()).map(mobileTrack),
    openHrtf: async () => {
      const selected = await chooseBinary();
      if (!selected) return null;
      const parsed = parseSofaBuffer(selected.bytes, selected.name);
      const token = `mobile-sofa:${encodeURIComponent(selected.token)}:${encodeURIComponent(selected.name)}`;
      sofaStore.set(token, { parsed, name: selected.name });
      return { path: token, name: selected.name, preset: '', sampleRate: parsed.sampleRate, directions: parsed.directions };
    },
    defaultHrtf: async () => window.desktop.hrtfPreset('sadie-ii-d1-ku100'),
    hrtfPreset: async (preset) => {
      const entry = presets[preset];
      if (!entry) throw new Error('未知 HRTF 预设');
      const data = await loadBundledHrtf(entry[0], 30);
      return { path: entry[0], preset, name: entry[1], sampleRate: data.sampleRate, directions: [data.leftDirection, data.rightDirection] };
    },
    inspectHrtf: async () => null,
    loadHrtf: async (filename, azimuth, elevation) => filename.startsWith('mobile-sofa:')
      ? loadMobileSofa(filename, azimuth, elevation)
      : loadBundledHrtf(filename, azimuth),
    systemStatus: async () => window.AndroidSoundstage?.globalEffectStatus
      ? JSON.parse(window.AndroidSoundstage.globalEffectStatus())
      : ({ installed: false, connected: false, mobileSupported: false }),
    toggleSystem: async (enabled) => {
      if (!window.AndroidSoundstage?.toggleGlobalEffects) throw new Error('手机端系统音效接口不可用。');
      return JSON.parse(window.AndroidSoundstage.toggleGlobalEffects(Boolean(enabled)));
    },
    applySystem: async (render) => {
      if (!window.AndroidSoundstage?.applyGlobalEffects) return;
      JSON.parse(window.AndroidSoundstage.applyGlobalEffects(JSON.stringify(render)));
    },
    openSystemSetup: async () => { throw new Error('手机端不需要 Equalizer APO。'); },
    onHidden: () => {},
  };
})();
