import { ASSET_IMAGES, type Product } from '../types';

export type ProductMediaSlide =
  | {
      id: string;
      kind: 'image';
      src: string;
      alt: string;
      label: string;
    }
  | {
      id: string;
      kind: 'video';
      src: string;
      label: string;
    }
  | {
      id: string;
      kind: 'embed';
      embedUrl: string;
      externalUrl: string;
      label: string;
    };

function isSafeHttpsUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function parseVideoSlide(rawUrl: string): ProductMediaSlide | null {
  const trimmed = rawUrl.trim();
  if (!trimmed || !isSafeHttpsUrl(trimmed)) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  const path = parsed.pathname;

  // Direct video file (MP4, WebM, MOV, OGG)
  if (/\.(mp4|webm|ogg|mov)(\?.*)?$/i.test(path)) {
    return {
      id: 'video-direct',
      kind: 'video',
      src: trimmed,
      label: 'Video',
    };
  }

  // YouTube / YouTube Shorts
  if (host === 'youtu.be' || host.endsWith('youtube.com')) {
    let videoId = '';
    if (host === 'youtu.be') {
      videoId = path.replace('/', '').split('/')[0] || '';
    } else if (path.startsWith('/shorts/')) {
      videoId = path.replace('/shorts/', '').split('/')[0] || '';
    } else if (path.startsWith('/embed/')) {
      videoId = path.replace('/embed/', '').split('/')[0] || '';
    } else {
      videoId = parsed.searchParams.get('v') || '';
    }

    if (/^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) {
      return {
        id: `yt-${videoId}`,
        kind: 'embed',
        embedUrl: `https://www.youtube-nocookie.com/embed/${videoId}?rel=0&playsinline=1`,
        externalUrl: trimmed,
        label: 'Video',
      };
    }
  }

  // Vimeo
  if (host === 'vimeo.com' || host === 'www.vimeo.com' || host === 'player.vimeo.com') {
    const match = path.match(/\/(?:video\/)?(\d{6,14})/);
    if (match?.[1]) {
      return {
        id: `vimeo-${match[1]}`,
        kind: 'embed',
        embedUrl: `https://player.vimeo.com/video/${match[1]}`,
        externalUrl: trimmed,
        label: 'Video',
      };
    }
  }

  return null;
}

/** Builds ordered story/gallery slides for a product (main photo, optional extra photos, optional video). */
export function buildProductMediaSlides(product: Product): ProductMediaSlide[] {
  const slides: ProductMediaSlide[] = [];

  const mainPhoto =
    product.customPhoto && product.customPhoto.trim().length > 0
      ? product.customPhoto.trim()
      : product.imageKey !== 'none'
        ? ASSET_IMAGES[product.imageKey]
        : null;

  if (mainPhoto) {
    slides.push({
      id: 'main-photo',
      kind: 'image',
      src: mainPhoto,
      alt: product.name,
      label: 'Foto',
    });
  }

  if (Array.isArray(product.galleryPhotos)) {
    product.galleryPhotos.forEach((url, idx) => {
      if (typeof url === 'string' && isSafeHttpsUrl(url.trim())) {
        slides.push({
          id: `gallery-${idx}`,
          kind: 'image',
          src: url.trim(),
          alt: `${product.name} (${idx + 2})`,
          label: `Foto ${idx + 2}`,
        });
      }
    });
  }

  if (typeof product.videoUrl === 'string' && product.videoUrl.trim().length > 0) {
    const videoSlide = parseVideoSlide(product.videoUrl);
    if (videoSlide) {
      slides.push(videoSlide);
    }
  }

  return slides;
}

export function productHasVideo(product: Product): boolean {
  if (typeof product.videoUrl !== 'string' || !product.videoUrl.trim()) return false;
  return parseVideoSlide(product.videoUrl) !== null;
}
