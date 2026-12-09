import Workspace from '../../workspace'
import { notFound } from 'next/navigation'

export default async function Page({
  params,
}: {
  params: Promise<{ feature?: string[] }>
}) {
  const path = (await params).feature || []
  const raw = path[0] || 'dashboard'
  const feature = raw === 'forecasts' ? 'forecasting' : raw
  if (
    path.length > 1 ||
    (path.length === 1 && !['inventory', 'forecasting', 'redistribution', 'alerts'].includes(feature))
  ) {
    notFound()
  }
  return <Workspace feature={feature} />
}
