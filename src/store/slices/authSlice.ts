import { mapAuthErrorMessage } from '../../services/authService';
import { createEmptySaveSlots } from '../../types/saveSlot';
import {
  createResetSessionFields,
  isProtectedView,
  type AuthSlice,
  type GameSliceCreator,
  type ResolvedGameStoreDeps,
  type StoreRuntimeContext,
} from '../types';

export function createAuthSlice(
  deps: ResolvedGameStoreDeps,
  runtime: StoreRuntimeContext,
): GameSliceCreator<AuthSlice> {
  return (set, get) => ({
    user: null,
    authLoading: deps.configured,
    authBusy: false,
    authError: null,
    isFirebaseConfigured: deps.configured,
    firebaseConfigError: deps.configError,
    missingEnvKeys: deps.missingKeys,
    authModalOpen: false,
    pendingStartAfterAuth: false,

    initAuth() {
      if (runtime.activeUnsubscribe) {
        runtime.activeUnsubscribe();
        runtime.activeUnsubscribe = null;
      }

      if (!deps.configured) {
        set({
          authLoading: false,
          user: null,
          slots: createEmptySaveSlots(),
        });
        return () => {};
      }

      let disposed = false;
      set({ authLoading: true });
      const unsub = deps.subscribeAuth((nextUser) => {
        if (disposed) {
          return;
        }
        runtime.slotsRequestCounter += 1;
        runtime.hallOfFameRequestCounter += 1;

        if (!nextUser) {
          set((state) => ({
            user: null,
            authLoading: false,
            authBusy: false,
            ...createResetSessionFields(),
            currentView: isProtectedView(state.currentView) ? 'home' : state.currentView,
          }));
          return;
        }

        set((state) => ({
          user: nextUser,
          authLoading: false,
          authBusy: false,
          authError: null,
          authModalOpen: state.pendingStartAfterAuth ? false : state.authModalOpen,
          pendingStartAfterAuth: false,
          currentView: state.pendingStartAfterAuth ? 'slots' : state.currentView,
        }));

        void get().refreshSlots();
        void get().loadUserHallOfFame();
      });

      runtime.activeUnsubscribe = unsub;
      return () => {
        disposed = true;
        runtime.slotsRequestCounter += 1;
        runtime.hallOfFameRequestCounter += 1;
        unsub();
        if (runtime.activeUnsubscribe === unsub) {
          runtime.activeUnsubscribe = null;
        }
      };
    },

    openAuthModal() {
      set({ authModalOpen: true, authError: null });
    },

    closeAuthModal() {
      set({ authModalOpen: false, pendingStartAfterAuth: false, authError: null });
    },

    async signInWithGoogle() {
      if (get().authBusy) {
        return;
      }
      if (!deps.configured) {
        set({
          authError: deps.configError ?? 'Firebase configuration is incomplete in .env.local.',
        });
        return;
      }

      set({ authBusy: true, authError: null, notice: null });
      try {
        await deps.googleLogin();
        set({ authBusy: false });
      } catch (error) {
        set({
          authBusy: false,
          authError: mapAuthErrorMessage(error),
        });
      }
    },

    async signOutUser() {
      if (!deps.configured || get().authBusy) {
        return;
      }
      set({ authBusy: true, authError: null, notice: null });
      try {
        await deps.logout();
        runtime.slotsRequestCounter += 1;
        runtime.hallOfFameRequestCounter += 1;
        set({
          authBusy: false,
          authModalOpen: false,
          pendingStartAfterAuth: false,
          user: null,
          ...createResetSessionFields(),
          currentView: 'home',
        });
      } catch (error) {
        set({
          authBusy: false,
          authError: mapAuthErrorMessage(error),
        });
      }
    },

    clearAuthError() {
      set({ authError: null });
    },
  });
}
