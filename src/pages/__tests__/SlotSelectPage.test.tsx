import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { createEmptySaveSlots, type SaveSlotSummary } from '../../types/saveSlot';
import { SlotSelectPage } from '../SlotSelectPage';

const testUser = {
  uid: 'uid-ui-1',
  displayName: 'Pemain Uji',
  email: 'pemain@gmail.com',
  photoURL: null,
};

describe('SlotSelectPage', () => {
  it('renders loading skeletons and error recovery state', () => {
    const onRefresh = vi.fn(async () => {});
    const { rerender } = render(
      <SlotSelectPage
        user={testUser}
        slots={createEmptySaveSlots()}
        slotsLoading={true}
        slotsError={null}
        busySlotId={null}
        busyAction={null}
        activeSlotId={null}
        notice={null}
        onBackHome={vi.fn()}
        onRefreshSlots={onRefresh}
        onNewChampionship={vi.fn(async () => {})}
        onLoadSlot={vi.fn(async () => {})}
        onDeleteSlot={vi.fn(async () => {})}
        onClearNotice={vi.fn()}
      />,
    );

    expect(screen.getByLabelText('Memuat slot 1')).toBeInTheDocument();

    rerender(
      <SlotSelectPage
        user={testUser}
        slots={createEmptySaveSlots()}
        slotsLoading={false}
        slotsError="Koneksi gagal."
        busySlotId={null}
        busyAction={null}
        activeSlotId={null}
        notice={null}
        onBackHome={vi.fn()}
        onRefreshSlots={onRefresh}
        onNewChampionship={vi.fn(async () => {})}
        onLoadSlot={vi.fn(async () => {})}
        onDeleteSlot={vi.fn(async () => {})}
        onClearNotice={vi.fn()}
      />,
    );

    expect(screen.getByText('Koneksi gagal.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Coba Muat Ulang' }));
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  it('renders occupied and empty slots with New Championship, Load / Continue, and Delete Slot confirmation', () => {
    const slots: readonly SaveSlotSummary[] = createEmptySaveSlots().map((slot, idx) =>
      idx === 0
        ? {
            slotId: 'slot_1',
            slotNumber: 1,
            status: 'occupied',
            metadata: {
              slotId: 'slot_1',
              slotNumber: 1,
              seasonName: 'Musim 2026 Alpha',
              seasonId: 'season-alpha',
              currentStage: 'group_stage',
              completedRaces: 12,
              totalRaces: 70,
              champion: null,
              schemaVersion: 1,
              updatedAt: '2026-12-02T12:00:00.000Z',
            },
          }
        : slot,
    );

    const onNewChampionship = vi.fn(async () => {});
    const onLoadSlot = vi.fn(async () => {});
    const onDeleteSlot = vi.fn(async () => {});

    render(
      <SlotSelectPage
        user={testUser}
        slots={slots}
        slotsLoading={false}
        slotsError={null}
        busySlotId={null}
        busyAction={null}
        activeSlotId={null}
        notice={null}
        onBackHome={vi.fn()}
        onRefreshSlots={vi.fn(async () => {})}
        onNewChampionship={onNewChampionship}
        onLoadSlot={onLoadSlot}
        onDeleteSlot={onDeleteSlot}
        onClearNotice={vi.fn()}
      />,
    );

    expect(screen.getByText('Musim 2026 Alpha')).toBeInTheDocument();
    expect(screen.getByText('12 / 70 Races')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Load / Continue' }));
    expect(onLoadSlot).toHaveBeenCalledWith('slot_1');

    fireEvent.click(screen.getByRole('button', { name: 'Delete Slot' }));
    fireEvent.click(screen.getByRole('button', { name: 'Konfirmasi Hapus' }));
    expect(onDeleteSlot).toHaveBeenCalledWith('slot_1');

    const newButtons = screen.getAllByRole('button', { name: 'New Championship' });
    expect(newButtons).toHaveLength(2);
    fireEvent.click(newButtons[0]!);
    expect(onNewChampionship).toHaveBeenCalledWith('slot_2', 'Championship 2026 — Slot 2');
  });
});
