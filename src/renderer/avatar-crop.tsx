import { useText } from './language.ts'
import { useLayoutEffect, useRef } from 'react'
import { avatarSize } from '../shared/avatar.ts'

export const avatarFormats = ['image/png', 'image/jpeg', 'image/webp']
const avatarUploadLimit = 10 * 1024 * 1024
const maxZoom = 3
const maxSourceSide = 2048

export type AvatarCrop = { source: HTMLCanvasElement; zoom: number; centerX: number; centerY: number }

function centeredCrop(source: HTMLCanvasElement): AvatarCrop {
  return { source, zoom: 1, centerX: source.width / 2, centerY: source.height / 2 }
}

export async function readAvatarCrop(file: File): Promise<AvatarCrop> {
  if (!avatarFormats.includes(file.type)) throw new Error('Choose a PNG, JPEG, or WebP image.')
  if (file.size > avatarUploadLimit) throw new Error('Choose an image up to 10 MB.')
  const image = await createImageBitmap(file).catch(() => { throw new Error('This image could not be opened.') })
  try {
    const longSide = Math.max(image.width, image.height)
    const shortSide = Math.min(image.width, image.height)
    const scale = Math.min(1, maxSourceSide / longSide, avatarSize * maxZoom / shortSide)
    const source = document.createElement('canvas')
    source.width = Math.max(1, Math.round(image.width * scale))
    source.height = Math.max(1, Math.round(image.height * scale))
    const context = source.getContext('2d')
    if (!context) throw new Error('This image could not be prepared.')
    context.imageSmoothingQuality = 'high'
    context.drawImage(image, 0, 0, source.width, source.height)
    return centeredCrop(source)
  } finally { image.close() }
}

function cropSide({ source, zoom }: AvatarCrop) {
  return Math.min(source.width, source.height) / zoom
}

function constrainCrop(crop: AvatarCrop): AvatarCrop {
  const half = cropSide(crop) / 2
  return {
    ...crop,
    centerX: Math.max(half, Math.min(crop.source.width - half, crop.centerX)),
    centerY: Math.max(half, Math.min(crop.source.height - half, crop.centerY)),
  }
}

function moveCrop(crop: AvatarCrop, dx: number, dy: number): AvatarCrop {
  const side = cropSide(crop)
  return constrainCrop({ ...crop, centerX: crop.centerX - dx * side, centerY: crop.centerY - dy * side })
}

function drawAvatar(canvas: HTMLCanvasElement, crop: AvatarCrop) {
  const context = canvas.getContext('2d')
  if (!context) throw new Error('This image could not be prepared.')
  const side = cropSide(crop)
  context.clearRect(0, 0, avatarSize, avatarSize)
  context.imageSmoothingQuality = 'high'
  context.drawImage(crop.source, crop.centerX - side / 2, crop.centerY - side / 2, side, side, 0, 0, avatarSize, avatarSize)
}

export function renderAvatarCrop(crop: AvatarCrop): string {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = avatarSize
  drawAvatar(canvas, crop)
  return canvas.toDataURL('image/png')
}

const arrowDirections = new Map<string, [number, number]>([
  ['ArrowLeft', [-1, 0]], ['ArrowRight', [1, 0]], ['ArrowUp', [0, -1]], ['ArrowDown', [0, 1]],
])

export function AvatarCropEditor({ crop, edit }: { crop: AvatarCrop; edit(update: (crop: AvatarCrop) => AvatarCrop): void }) {
  const tr=useText()
  const canvas = useRef<HTMLCanvasElement>(null)
  const drag = useRef<{ id: number; x: number; y: number } | null>(null)
  const zoomPercent = Math.round(crop.zoom * 100)

  useLayoutEffect(() => { if (canvas.current) drawAvatar(canvas.current, crop) }, [crop])

  return <div className="avatar-crop">
    <canvas ref={canvas} className="avatar-crop-preview" width={avatarSize} height={avatarSize} tabIndex={0} aria-label={tr("Avatar crop preview")} aria-describedby="avatar-crop-instructions"
      onPointerDown={(event) => {
        if (!event.isPrimary || event.button !== 0) return
        event.currentTarget.setPointerCapture(event.pointerId)
        drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY }
      }}
      onPointerMove={(event) => {
        const previous = drag.current
        if (previous?.id !== event.pointerId) return
        const size = event.currentTarget.getBoundingClientRect().width
        const dx = (event.clientX - previous.x) / size
        const dy = (event.clientY - previous.y) / size
        drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY }
        edit((current) => moveCrop(current, dx, dy))
      }}
      onLostPointerCapture={(event) => { if (drag.current?.id === event.pointerId) drag.current = null }}
      onKeyDown={(event) => {
        const direction = arrowDirections.get(event.key)
        if (!direction) return
        event.preventDefault()
        const step = event.shiftKey ? 0.1 : 0.02
        edit((current) => moveCrop(current, direction[0] * step, direction[1] * step))
      }}
    />
    <div className="avatar-crop-controls">
      <label className="avatar-crop-zoom">{tr("Zoom")} <span aria-hidden="true">{zoomPercent}%</span>
        <input type="range" min={1} max={maxZoom} step={0.05} value={crop.zoom} aria-valuetext={`${zoomPercent}%`} onChange={(event) => {
          const zoom = Number(event.currentTarget.value)
          edit((current) => constrainCrop({ ...current, zoom }))
        }} />
      </label>
      <p id="avatar-crop-instructions" className="muted">{tr("Drag the image or use the arrow keys to reposition it.")}</p>
      <button type="button" className="button secondary" onClick={() => edit(({ source }) => centeredCrop(source))}>{tr("Reset crop")}</button>
    </div>
  </div>
}
