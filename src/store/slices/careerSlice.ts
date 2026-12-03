import { mapFirestoreErrorMessage } from '../../services/saveSlotService';
import {
  type CareerSlice,
  type GameSliceCreator,
  type ResolvedGameStoreDeps,
  type StoreRuntimeContext,
} from '../types';

export function createCareerSlice(
  deps: ResolvedGameStoreDeps,
  runtime: StoreRuntimeContext,
): GameSliceCreator<CareerSlice> {
  return (set, get) => ({
    hallOfFame: null,
    hallOfFameLoading: false,
    hallOfFameError: null,

    async loadUserHallOfFame() {
      const { user } = get();
      if (!user) {
        return;
      }

      const expectedUid = user.uid;
      runtime.hallOfFameRequestCounter += 1;
      const requestId = runtime.hallOfFameRequestCounter;
      set({ hallOfFameLoading: true, hallOfFameError: null });

      try {
        const hallOfFame = await deps.fetchHallOfFame(expectedUid);
        if (requestId !== runtime.hallOfFameRequestCounter || get().user?.uid !== expectedUid) {
          return;
        }
        set({
          hallOfFame,
          hallOfFameLoading: false,
          hallOfFameError: null,
        });
      } catch (error) {
        if (requestId !== runtime.hallOfFameRequestCounter || get().user?.uid !== expectedUid) {
          return;
        }
        set({
          hallOfFameLoading: false,
          hallOfFameError: mapFirestoreErrorMessage(error),
        });
      }
    },
  });
}
