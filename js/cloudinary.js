import { APP_CONFIG, isCloudinaryConfigured } from './config.js';

const CLOUDINARY_UPLOAD_TOKEN = '/image/upload/';

export function buildCloudinaryUrl(originalUrl, transforms) {
  if (!originalUrl || !originalUrl.includes(CLOUDINARY_UPLOAD_TOKEN) || !transforms) {
    return originalUrl;
  }
  const [prefix, rest] = originalUrl.split(CLOUDINARY_UPLOAD_TOKEN);
  return `${prefix}${CLOUDINARY_UPLOAD_TOKEN}${transforms}/${rest}`;
}

function getCropAspect(itemOrUrl) {
  if (typeof itemOrUrl === 'object' && itemOrUrl?.cropAspect) {
    return itemOrUrl.cropAspect;
  }
  return '';
}

export function extractRawImageUrl(itemOrUrl) {
  return typeof itemOrUrl === 'string' ? itemOrUrl : (itemOrUrl?.imageUrl || '');
}

export function getThumbnailUrl(itemOrUrl) {
  const url = extractRawImageUrl(itemOrUrl);
  const cropAspect = getCropAspect(itemOrUrl);
  // Never combine c_fill and c_limit in the same Cloudinary transformation segment
  const transforms = cropAspect
    ? `c_fill,g_auto,ar_${cropAspect},w_520,f_auto,q_auto:good`
    : 'f_auto,q_auto:good,w_520,c_limit';
  return buildCloudinaryUrl(url, transforms);
}

export function getPreviewUrl(itemOrUrl) {
  const url = extractRawImageUrl(itemOrUrl);
  const cropAspect = getCropAspect(itemOrUrl);
  const transforms = cropAspect
    ? `c_fill,g_auto,ar_${cropAspect},w_1080,f_auto,q_auto:best`
    : 'f_auto,q_auto:best,w_1280,c_limit';
  return buildCloudinaryUrl(url, transforms);
}

export function getDownloadUrl(itemOrUrl, filenameSlug = '2d-cartoon-bg-2k') {
  const url = extractRawImageUrl(itemOrUrl);
  const cropAspect = getCropAspect(itemOrUrl);
  const safeName = filenameSlug.replace(/[^a-z0-9-_]/gi, '-').toLowerCase() || 'toonbg-2k';
  const transforms = cropAspect
    ? `c_fill,g_auto,ar_${cropAspect}/fl_attachment:${safeName}`
    : `fl_attachment:${safeName}`;
  return buildCloudinaryUrl(url, transforms);
}

export function formatBytes(bytes) {
  const b = Number(bytes || 0);
  if (!b || Number.isNaN(b)) return '2K HD';
  if (b >= 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(1)} MB`;
  if (b >= 1024) return `${Math.round(b / 1024)} KB`;
  return `${b} B`;
}

export async function fetchRemoteFileSize(item) {
  if (item?.fileSizeBytes) return item.fileSizeBytes;
  const url = extractRawImageUrl(item);
  if (!url || url.startsWith('data:')) return 0;
  try {
    const res = await fetch(getDownloadUrl(item, item?.title), { method: 'HEAD', mode: 'cors' });
    const len = Number(res.headers.get('content-length') || 0);
    return len > 0 ? len : 0;
  } catch {
    return 0;
  }
}

export async function downloadOriginalImage(itemOrUrl, title) {
  const safeName = (title || 'toonbg-2k-hd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  const attachUrl = getDownloadUrl(itemOrUrl, safeName);

  try {
    const response = await fetch(attachUrl, { mode: 'cors' });
    if (!response.ok) throw new Error('Fetch failed');
    const blob = await response.blob();
    const ext = blob.type.includes('png') ? 'png' : blob.type.includes('webp') ? 'webp' : 'jpg';
    const blobUrl = URL.createObjectURL(blob);

    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = `${safeName}-2k-hd.${ext}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 4000);
    return true;
  } catch {
    const a = document.createElement('a');
    a.href = attachUrl;
    a.download = `${safeName}-2k-hd.jpg`;
    a.target = '_blank';
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
    return false;
  }
}

export function uploadToCloudinary(file, onProgress) {
  if (!isCloudinaryConfigured()) {
    return Promise.reject(new Error('Cloudinary is not configured in js/config.js.'));
  }

  const { cloudName, uploadPreset, folder } = APP_CONFIG.cloudinary;
  const endpoint = `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/image/upload`;

  return new Promise((resolve, reject) => {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('upload_preset', uploadPreset);
    if (folder) formData.append('folder', folder);

    const xhr = new XMLHttpRequest();
    xhr.open('POST', endpoint);

    xhr.upload.addEventListener('progress', (event) => {
      if (event.lengthComputable && typeof onProgress === 'function') {
        onProgress(Math.round((event.loaded / event.total) * 100));
      }
    });

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        const data = JSON.parse(xhr.responseText);
        resolve({
          imageUrl: data.secure_url,
          publicId: data.public_id,
          width: data.width,
          height: data.height,
          bytes: data.bytes,
        });
      } else {
        let msg = `Cloudinary upload failed (${xhr.status})`;
        try {
          const err = JSON.parse(xhr.responseText);
          if (err?.error?.message) msg = err.error.message;
        } catch {
          // keep default message
        }
        reject(new Error(msg));
      }
    };

    xhr.onerror = () => reject(new Error('Network error while uploading to Cloudinary.'));
    xhr.send(formData);
  });
}
