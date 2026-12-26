/**
 * Central configuration for ToonBG Studio.
 */
export const APP_CONFIG = {
  siteName: 'ToonBG Studio',
  siteTagline: '2D Cartoon Story Backgrounds • 2K HD',
  contactEmail: 'support@toonbgstudio.example',
  pageSize: 20,
  downloadTimerSeconds: 4,

  categories: [
    'All',
    'Village',
    'Jungle & Forest',
    'Royal Palace',
    'City & Street',
    'School',
    'Indoor & Room',
    'Night & Horror',
    'Hospital & Police',
    'Fantasy & Magic',
  ],

  /**
   * Maps legacy category labels to the clean English categories for seamless filtering.
   */
  categoryAliases: {
    'Village / Gaon': 'Village',
    'Jungle / Forest': 'Jungle & Forest',
    'Mahal / Royal': 'Royal Palace',
    'City / Market': 'City & Street',
    'School / College': 'School',
  },

  firebase: {
    apiKey: 'AIzaSyA9gUg3WjeaWebwSi7hKyOFKRGGcKh6PtY',
    authDomain: 'anti-gravity-6c9f0.firebaseapp.com',
    projectId: 'anti-gravity-6c9f0',
    storageBucket: 'anti-gravity-6c9f0.firebasestorage.app',
    messagingSenderId: '310910287753',
    appId: '1:310910287753:web:fd1b111143906917652b58',
    measurementId: 'G-H21QE2ETD9',
  },

  cloudinary: {
    cloudName: 'kxgcxmfk',
    uploadPreset: 'anti gravity',
    folder: 'toonbg-2d-backgrounds',
  },

  adminEmails: ['shritasingh123@gmail.com'],

  ads: {
    showPlaceholders: false,
    slots: {
      homeTop: '',
      inFeed: '',
      detailTop: '',
      detailBottom: '',
    },
  },
};

export function isFirebaseConfigured() {
  const fb = APP_CONFIG.firebase;
  return Boolean(fb.apiKey && fb.projectId && fb.authDomain);
}

export function isCloudinaryConfigured() {
  const cl = APP_CONFIG.cloudinary;
  return Boolean(cl.cloudName && cl.uploadPreset);
}

export function normalizeCategoryName(cat) {
  return APP_CONFIG.categoryAliases[cat] || cat || 'Village';
}
