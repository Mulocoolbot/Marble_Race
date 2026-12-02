import { isProtectedView, type GameSliceCreator, type UiSlice } from '../types';

export function createUiSlice(): GameSliceCreator<UiSlice> {
  return (set, get) => ({
    currentView: 'home',
    notice: null,

    handleStartClick() {
      const { user } = get();
      if (user) {
        set({ currentView: 'slots', authModalOpen: false, pendingStartAfterAuth: false });
        void get().refreshSlots();
        return;
      }
      set({ authModalOpen: true, pendingStartAfterAuth: true, authError: null });
    },

    navigateTo(view) {
      if (isProtectedView(view) && !get().user) {
        set({ authModalOpen: true, pendingStartAfterAuth: true });
        return;
      }
      if (view === 'group_draw' && !get().pendingDraw) {
        set({ currentView: 'slots', notice: null });
        return;
      }
      if (view === 'championship_hub' && (!get().activeSeason || !get().activeSlotId)) {
        set({ currentView: 'slots', notice: null });
        return;
      }
      if (view === 'live_race' && (!get().activeSeason || !get().activeLiveRaceRequest)) {
        set({ currentView: get().activeSeason ? 'championship_hub' : 'slots', notice: null });
        return;
      }
      set({ currentView: view, notice: null });
    },

    clearNotice() {
      set({ notice: null });
    },
  });
}
