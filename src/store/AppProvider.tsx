import React, { useState, useCallback, useMemo } from 'react'
import { AppCtx, type Toast, type ToastAction } from './AppContext'
import type { QuickAdd } from '../utils/quickAdd'
import type { TabId, Transaction } from '../types'

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [activeTab, setActiveTab] = useState<TabId>('home')
  const [isAddOpen, setAddOpen] = useState(false)
  const [addDraft, setAddDraft] = useState<QuickAdd | null>(null)
  const [editTx, setEditTx] = useState<Transaction | null>(null)
  const [toast, setToast] = useState<Toast | null>(null)

  const openAdd = useCallback(() => { setAddDraft(null); setAddOpen(true) }, [])
  const openQuickAdd = useCallback((draft: QuickAdd) => { setAddDraft(draft); setAddOpen(true) }, [])
  // черновик гасим вместе с формой: иначе следующее «+» открылось бы с чужой суммой
  const closeAdd = useCallback(() => { setAddOpen(false); setAddDraft(null) }, [])
  const showToast = useCallback((msg: string, action?: ToastAction) => {
    const next: Toast = { msg, action }
    setToast(next)
    // сравниваем по ссылке: более свежее уведомление своим таймером не гасим
    setTimeout(() => setToast(t => (t === next ? null : t)), action ? 6000 : 2600)
  }, [])
  const hideToast = useCallback(() => setToast(null), [])

  const value = useMemo(
    () => ({
      activeTab, setActiveTab, isAddOpen, openAdd, openQuickAdd, addDraft, closeAdd,
      editTx, setEditTx, toast, showToast, hideToast,
    }),
    [activeTab, isAddOpen, openAdd, openQuickAdd, addDraft, closeAdd, editTx, toast, showToast, hideToast],
  )
  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>
}
