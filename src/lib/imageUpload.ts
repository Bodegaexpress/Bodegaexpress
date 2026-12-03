import { BLUEPRINT_LIMITS } from '../types';

export async function compressImageFileToDataUrl(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Seleccioná un archivo de imagen válido (JPG, PNG o WEBP).');
  }

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('No se pudo leer el archivo.'));
    };
    reader.onerror = () => reject(new Error('Error al leer la imagen.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('No se pudo procesar la imagen seleccionada.'));
    image.src = dataUrl;
  });

  const maxDimension = 720;
  let width = img.width;
  let height = img.height;
  if (width > maxDimension || height > maxDimension) {
    if (width >= height) {
      height = Math.round((height * maxDimension) / width);
      width = maxDimension;
    } else {
      width = Math.round((width * maxDimension) / height);
      height = maxDimension;
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('No se pudo optimizar la foto en este navegador.');
  }

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  let quality = 0.8;
  let compressed = canvas.toDataURL('image/jpeg', quality);
  while (compressed.length > BLUEPRINT_LIMITS.PHOTO_MAX && quality > 0.35) {
    quality -= 0.12;
    compressed = canvas.toDataURL('image/jpeg', quality);
  }

  if (compressed.length > BLUEPRINT_LIMITS.PHOTO_MAX) {
    throw new Error('La foto es demasiado pesada. Probá con una imagen más pequeña.');
  }

  return compressed;
}
