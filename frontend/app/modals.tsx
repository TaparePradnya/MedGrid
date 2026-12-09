'use client'
import { useEffect, useRef } from 'react'

type Row = Record<string, any>

function DialogShell({
  titleId,
  onClose,
  children,
}: {
  titleId: string
  onClose: () => void
  children: React.ReactNode
}) {
  const cardRef = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const dialog = cardRef.current
    dialog?.showModal()
    return () => dialog?.close()
  }, [])

  return (
    <dialog ref={cardRef} className="modal-card" aria-labelledby={titleId} onCancel={onClose}
      onPointerDown={event => {
        const box = event.currentTarget.getBoundingClientRect()
        if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) onClose()
      }}>
      {children}
    </dialog>
  )
}

export function InventoryModal({
  mode,
  formState,
  setFormState,
  busy,
  onClose,
  onSubmit,
}: {
  mode: 'add' | 'edit'
  formState: {
    facility_id: string
    medicine_code: string
    medicine_name: string
    category: string
    min_stock_limit: number
    lot_number: string
    quantity: number
    expiry_date: string
  }
  setFormState: React.Dispatch<
    React.SetStateAction<{
      facility_id: string
      medicine_code: string
      medicine_name: string
      category: string
      min_stock_limit: number
      lot_number: string
      quantity: number
      expiry_date: string
    }>
  >
  busy: boolean
  onClose: () => void
  onSubmit: (e: React.FormEvent) => void
}) {
  return (
    <DialogShell titleId="inventory-modal-title" onClose={onClose}>
      <h2 id="inventory-modal-title">{mode === 'add' ? 'Add Medicine / Batch' : 'Edit Medicine Batch'}</h2>
      <form className="modal-form" onSubmit={onSubmit}>
        <div className="modal-row">
          <label>
            Facility ID
            <input
              required
              disabled={mode === 'edit'}
              value={formState.facility_id}
              onChange={(e) => setFormState((s) => ({ ...s, facility_id: e.target.value }))}
            />
          </label>
          <label>
            Medicine Code
            <input
              required
              disabled={mode === 'edit'}
              placeholder="e.g. M021"
              value={formState.medicine_code}
              onChange={(e) => setFormState((s) => ({ ...s, medicine_code: e.target.value }))}
            />
          </label>
        </div>
        <label>
          Medicine Name
          <input
            required
            placeholder="e.g. Azithromycin 500mg"
            value={formState.medicine_name}
            onChange={(e) => setFormState((s) => ({ ...s, medicine_name: e.target.value }))}
          />
        </label>
        <div className="modal-row">
          <label>
            Category
            <input
              required
              value={formState.category}
              onChange={(e) => setFormState((s) => ({ ...s, category: e.target.value }))}
            />
          </label>
          <label>
            Lot Number
            <input
              required
              value={formState.lot_number}
              onChange={(e) => setFormState((s) => ({ ...s, lot_number: e.target.value }))}
            />
          </label>
        </div>
        <div className="modal-row">
          <label>
            Quantity
            <input
              type="number"
              min={0}
              required
              value={formState.quantity}
              onChange={(e) => setFormState((s) => ({ ...s, quantity: Number(e.target.value) }))}
            />
          </label>
          <label>
            Min Stock Limit
            <input
              type="number"
              min={0}
              required
              value={formState.min_stock_limit}
              onChange={(e) => setFormState((s) => ({ ...s, min_stock_limit: Number(e.target.value) }))}
            />
          </label>
        </div>
        <label>
          Expiry Date
          <input
            type="date"
            required
            value={formState.expiry_date}
            onChange={(e) => setFormState((s) => ({ ...s, expiry_date: e.target.value }))}
          />
        </label>
        <div className="modal-actions">
          <button type="button" className="btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" disabled={busy}>
            {busy ? 'Saving…' : 'Save'}
          </button>
        </div>
      </form>
    </DialogShell>
  )
}

export function AdjustStockModal({
  target,
  qty,
  setQty,
  reason,
  setReason,
  busy,
  onClose,
  onSubmit,
}: {
  target: { item: Row; type: 'receipt' | 'issue' }
  qty: number
  setQty: (n: number) => void
  reason: string
  setReason: (s: string) => void
  busy: boolean
  onClose: () => void
  onSubmit: (e: React.FormEvent) => void
}) {
  return (
    <DialogShell titleId="adjust-modal-title" onClose={onClose}>
      <h2 id="adjust-modal-title">
        {target.type === 'receipt' ? 'Add Stock Receipt' : 'Issue / Dispense Stock'}
      </h2>
      <p className="kpi-meta" style={{ margin: '0 0 12px' }}>
        {target.item.medicine_name} · {target.item.facility_id} · Lot {target.item.lot_number} (Current:{' '}
        {target.item.quantity} units)
      </p>
      <form className="modal-form" onSubmit={onSubmit}>
        <label>
          Quantity (units)
          <input
            type="number"
            min={1}
            required
            value={qty}
            onChange={(e) => setQty(Math.max(1, Math.trunc(Number(e.target.value) || 1)))}
          />
        </label>
        <label>
          Reason / Reference
          <input
            value={reason}
            placeholder={target.type === 'receipt' ? 'Supplier replenishment' : 'Ward dispensation'}
            onChange={(e) => setReason(e.target.value)}
          />
        </label>
        <div className="modal-actions">
          <button type="button" className="btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" disabled={busy}>
            {busy ? 'Updating…' : target.type === 'receipt' ? 'Confirm Receipt' : 'Confirm Issue'}
          </button>
        </div>
      </form>
    </DialogShell>
  )
}

export function ConfirmModal({
  title,
  message,
  confirmLabel,
  danger = false,
  busy,
  onClose,
  onConfirm,
}: {
  title: string
  message: string
  confirmLabel: string
  danger?: boolean
  busy: boolean
  onClose: () => void
  onConfirm: () => void
}) {
  return (
    <DialogShell titleId="confirm-modal-title" onClose={onClose}>
      <h2 id="confirm-modal-title">{title}</h2>
      <p style={{ margin: '0 0 18px', color: 'var(--text-muted)', lineHeight: 1.5 }}>{message}</p>
      <div className="modal-actions">
        <button type="button" className="btn-secondary" onClick={onClose}>
          Cancel
        </button>
        <button
          type="button"
          className={danger ? 'btn-danger' : ''}
          disabled={busy}
          onClick={onConfirm}
        >
          {busy ? 'Processing…' : confirmLabel}
        </button>
      </div>
    </DialogShell>
  )
}

export function EmailModal({
  emailForm,
  setEmailForm,
  busy,
  onClose,
  onSubmit,
}: {
  emailForm: { recipient: string; subject: string; message: string }
  setEmailForm: React.Dispatch<React.SetStateAction<{ recipient: string; subject: string; message: string }>>
  busy: boolean
  onClose: () => void
  onSubmit: (e: React.FormEvent) => void
}) {
  return (
    <DialogShell titleId="email-modal-title" onClose={onClose}>
      <h2 id="email-modal-title">Send Alert Email</h2>
      <form className="modal-form" onSubmit={onSubmit}>
        <label>
          Recipient Email
          <input
            type="email"
            required
            placeholder="admin@hospital.org"
            value={emailForm.recipient}
            onChange={(e) => setEmailForm((s) => ({ ...s, recipient: e.target.value }))}
          />
        </label>
        <label>
          Subject
          <input
            required
            value={emailForm.subject}
            onChange={(e) => setEmailForm((s) => ({ ...s, subject: e.target.value }))}
          />
        </label>
        <label>
          Message
          <textarea
            rows={4}
            required
            value={emailForm.message}
            onChange={(e) => setEmailForm((s) => ({ ...s, message: e.target.value }))}
          />
        </label>
        <div className="modal-actions">
          <button type="button" className="btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" disabled={busy}>
            {busy ? 'Sending…' : 'Send Email'}
          </button>
        </div>
      </form>
    </DialogShell>
  )
}
