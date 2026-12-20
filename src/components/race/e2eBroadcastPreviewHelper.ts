export type E2eBroadcastPreviewMode =
  | 'starting-grid'
  | 'photo-finish-var'
  | 'race-highlights'
  | 'race-podium'
  | 'full-phase-lifecycle';

export function resolveE2eBroadcastPreviewMode(): E2eBroadcastPreviewMode | null {
  if (import.meta.env.VITE_E2E_MOCK_AUTH !== 'true' || typeof window === 'undefined') {
    return null;
  }
  const param = new URLSearchParams(window.location.search).get('e2ePreview');
  if (
    param === 'starting-grid' ||
    param === 'photo-finish-var' ||
    param === 'race-highlights' ||
    param === 'race-podium' ||
    param === 'full-phase-lifecycle'
  ) {
    return param;
  }
  return null;
}
