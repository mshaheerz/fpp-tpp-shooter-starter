import { ImageLoader } from 'three'
import { isTouch } from '../common/device'

/** Pictures up to this size (px) stay as they are. */
const SMALL = 512

const half = (size: number) => Math.max(1, Math.round(size / 2))
const isLarge = ({ width, height }: { width: number; height: number }) => Math.max(width, height) > SMALL

/**
 * On a phone, halve every large picture on models and surfaces as it is loaded. That takes a quarter
 * of the graphics memory; with all of it, the browser may close the page. Call before the first download.
 */
export function useLightPictures() {
  if (!isTouch) return

  // For the pictures inside models.
  const decode = window.createImageBitmap.bind(window) as (source: ImageBitmapSource, options?: ImageBitmapOptions) => Promise<ImageBitmap>
  window.createImageBitmap = (async (source: ImageBitmapSource, options?: ImageBitmapOptions) => {
    const whole = await decode(source, options)
    if (!(source instanceof Blob) || !isLarge(whole)) return whole
    // `options` were applied already, such as turning the picture upside down.
    const smaller = await decode(whole, {
      resizeWidth: half(whole.width), resizeHeight: half(whole.height), resizeQuality: 'medium', premultiplyAlpha: 'none', colorSpaceConversion: 'none',
    })
    whole.close()
    return smaller
  }) as typeof window.createImageBitmap

  // For pictures on their own.
  const { load } = ImageLoader.prototype
  ImageLoader.prototype.load = function (url, onLoad, onProgress, onError) {
    return load.call(this, url, (image) => {
      // The sky fills the whole view.
      if (url.includes('/sky/') || !isLarge(image)) {
        onLoad?.(image)
        return
      }
      const canvas = document.createElement('canvas')
      canvas.width = half(image.width)
      canvas.height = half(image.height)
      canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height)
      onLoad?.(canvas as unknown as HTMLImageElement)
    }, onProgress, onError)
  }
}
