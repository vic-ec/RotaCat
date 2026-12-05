import { useCallback, useState } from 'react'
import Cropper from 'react-easy-crop'
import Modal from '../../components/Modal'

// ── Avatar crop modal ────────────────────────────────────────
export default function AvatarCropModal({ imageSrc, onCancel, onConfirm, saving }) {
  const [crop, setCrop] = useState({ x: 0, y: 0 })
  const [zoom, setZoom] = useState(1)
  const [croppedAreaPixels, setCroppedAreaPixels] = useState(null)

  const onCropComplete = useCallback((_area, areaPixels) => {
    setCroppedAreaPixels(areaPixels)
  }, [])

  return (
    <Modal
      title="Adjust your photo"
      onClose={saving ? () => {} : onCancel}
      maxWidthClassName="md:max-w-sm"
      footer={(
        <>
          <button
            onClick={() => onConfirm(croppedAreaPixels)}
            disabled={saving || !croppedAreaPixels}
            className="btn-primary btn-sheet"
          >
            {saving ? 'Saving…' : 'Save photo'}
          </button>
          <button onClick={onCancel} disabled={saving} className="btn-secondary btn-sheet">
            Cancel
          </button>
        </>
      )}
    >
      <div className="relative h-72 w-full overflow-hidden rounded-lg bg-canvas-sunken">
        <Cropper
          image={imageSrc}
          crop={crop}
          zoom={zoom}
          aspect={1}
          cropShape="round"
          showGrid={false}
          onCropChange={setCrop}
          onZoomChange={setZoom}
          onCropComplete={onCropComplete}
        />
      </div>
      <div className="mt-4">
        <label className="label-text">Zoom</label>
        <input
          type="range"
          min={1}
          max={3}
          step={0.01}
          value={zoom}
          onChange={e => setZoom(Number(e.target.value))}
          className="w-full accent-accent"
        />
      </div>
    </Modal>
  )
}
