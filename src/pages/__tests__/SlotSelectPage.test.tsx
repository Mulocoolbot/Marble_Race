import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createEmptySaveSlots, type SaveSlotSummary } from '../../types/saveSlot';
import { SlotSelectPage } from '../SlotSelectPage';

describe('SlotSelectPage', () => {
  afterEach(() => {
    cleanup();
  });

  it('renders loading skeletons and error recovery state', () => {
    const onRefresh = vi.fn(async () => {});
    const { rerender } = render(
      <SlotSelectPage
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

    expect(screen.getByLabelText('Loading slot 1')).toBeInTheDocument();

    rerender(
      <SlotSelectPage
        slots={createEmptySaveSlots()}
        slotsLoading={false}
        slotsError="Connection failed."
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

    expect(screen.getByText('Connection failed.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  it('renders vertical occupied and empty slots with clickable cards, track SVG thumbnail, and isolated delete confirmation', () => {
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

    const { container } = render(
      <SlotSelectPage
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

    expect(container.textContent).not.toMatch(/uid/i);
    expect(container.textContent).not.toMatch(/@/);

    expect(screen.getByText('Musim 2026 Alpha')).toBeInTheDocument();
    expect(screen.getByText('Round 12 / 70')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /circuit preview/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Load Slot 1: Musim 2026 Alpha' }));
    expect(onLoadSlot).toHaveBeenCalledWith('slot_1');

    // Opening delete confirmation, clicking card background, canceling, and confirming delete must NEVER trigger onLoadSlot
    fireEvent.click(screen.getByRole('button', { name: 'Delete Slot' }));
    expect(onLoadSlot).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Load Slot 1: Musim 2026 Alpha' }));
    expect(onLoadSlot).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onLoadSlot).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Delete Slot' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Delete' }));
    expect(onDeleteSlot).toHaveBeenCalledWith('slot_1');
    expect(onLoadSlot).toHaveBeenCalledTimes(1);

    const emptySlots = screen.getAllByRole('button', { name: /Empty Slot/i });
    expect(emptySlots).toHaveLength(2);
    fireEvent.click(emptySlots[0]!);
    expect(onNewChampionship).toHaveBeenCalledWith('slot_2', 'Championship 2026 — Slot 2');
  });
});
