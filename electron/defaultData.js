const path = require('path');
const os = require('os');

function generateHyperId(seed = '') {
  const num = Math.floor(100000 + Math.random() * 899999);
  return `HY-${num}`;
}

function createDefaultState(appDataDir) {
  const totalRamMb = Math.round(os.totalmem() / (1024 * 1024));
  const defaultMaxRam = Math.min(8192, Math.max(2048, Math.floor(totalRamMb * 0.45 / 512) * 512));

  return {
    brandName: 'Hyper Launcher',
    coins: 0,
    isPro: false,
    proPlan: null, // 'monthly' | 'yearly' | 'lifetime'
    proExpiresAt: null,
    activeAccountId: 'acc-1',
    accounts: [
      {
        id: 'acc-1',
        hyperId: 'HY-100001',
        username: 'HyperPlayer',
        type: 'offline',
        skinId: 'skin-steve-cyber',
        badge: 'Yangi O\'yinchi',
        addedAt: Date.now()
      },
      {
        id: 'acc-2',
        hyperId: 'HY-100002',
        username: 'BuilderUZ',
        type: 'elyby',
        skinId: 'skin-emerald-knight',
        badge: 'Builder',
        addedAt: Date.now() - 86400000
      }
    ],
    activeProfileId: 'prof-fabric-opt',
    profiles: [
      {
        id: 'prof-fabric-opt',
        name: 'Hyper FPS+ (Fabric)',
        mcVersion: '1.20.4',
        loader: 'fabric',
        customVersion: '',
        icon: 'zap',
        description: 'Yuqori FPS, Sodium va asosiy optimizatsiya modlari',
        requiredMods: [
          { id: 'AANobbMI', title: 'Sodium', slug: 'sodium' },
          { id: 'P7dR8mSH', title: 'Fabric API', slug: 'fabric-api' },
          { id: 'YL57xq9U', title: 'Iris Shaders', slug: 'iris' }
        ],
        playtimeMinutes: 142
      },
      {
        id: 'prof-vanilla',
        name: 'Toza Vanilla 1.21.4',
        mcVersion: '1.21.4',
        loader: 'vanilla',
        customVersion: '',
        icon: 'box',
        description: 'Rasmiy toza Minecraft tajribasi',
        requiredMods: [],
        playtimeMinutes: 65
      },
      {
        id: 'prof-pvp',
        name: 'PvP & Server Pack',
        mcVersion: '1.20.1',
        loader: 'fabric',
        customVersion: '',
        icon: 'swords',
        description: 'Hamkor serverlar va PvP uchun tezkor to\'plam',
        requiredMods: [
          { id: 'AANobbMI', title: 'Sodium', slug: 'sodium' },
          { id: 'P7dR8mSH', title: 'Fabric API', slug: 'fabric-api' }
        ],
        playtimeMinutes: 310
      }
    ],
    servers: [
      {
        id: 'srv-hyper-main',
        name: 'Hyper Main Hub',
        host: 'mc.hypixel.net',
        port: 25565,
        mode: 'Survival / SkyBlock / BedWars',
        version: '1.20.4',
        badge: 'RASMIY HAMKOR',
        featured: true,
        accent: '#10b981',
        description: 'Asosiy hamkorlik serveri: maxsus eventlar, coin mukofotlar va past ping.'
      },
      {
        id: 'srv-anarchy',
        name: 'SilkRoad SMP & Anarchy',
        host: 'play.cubecraft.net',
        port: 25565,
        mode: 'SMP / Klanlar',
        version: '1.20.1 - 1.21.4',
        badge: 'YANGI SEZON',
        featured: true,
        accent: '#f59e0b',
        description: 'Hamkorlar bilan ochilgan klanlar va iqtisodiyot serveri.'
      },
      {
        id: 'srv-local',
        name: 'Mahalliy Test Server',
        host: '127.0.0.1',
        port: 25565,
        mode: 'Private / Dev',
        version: '1.20.4',
        badge: 'LOKAL',
        featured: false,
        accent: '#38bdf8',
        description: 'Hamkorlar bilan yangi modlarni sinash uchun shaxsiy server.'
      }
    ],
    ownedCosmetics: ['cape-emerald', 'pet-bee', 'aura-none'],
    equippedCosmetics: {
      cape: null,
      pet: 'pet-bee',
      wings: null,
      hat: null,
      aura: null
    },
    activeSkinId: 'skin-namemc-clownpierce',
    customSkins: [],
    wallpaper: {
      type: 'animated', // 'static' | 'animated'
      id: 'anim-aurora-voxels',
      customImageData: null,
      blur: 4,
      dim: 42
    },
    settings: {
      gameRoot: path.join(appDataDir, '.hyper-launcher'),
      minRamMb: 1024,
      maxRamMb: defaultMaxRam,
      width: 1280,
      height: 720,
      fullscreen: false,
      javaPath: '',
      jvmArgs: '-XX:+UseG1GC -XX:+UnlockExperimentalVMOptions -XX:G1NewSizePercent=20',
      closeOnLaunch: false,
      language: 'uz',
      accentColor: '#10b981',
      portalUrl: 'https://hyper-launcher.onrender.com',
      autoServerSkin: true
    },
    telegram: null,
    redeemedCodes: []
  };
}

module.exports = { createDefaultState, generateHyperId };
