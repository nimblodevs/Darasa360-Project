import { TimetableSlot, TimetableConflict } from './timetable.types.ts';

export class ConflictDetectorEngine {
  public static validatePlacement(
    slot: TimetableSlot,
    existingSlots: TimetableSlot[],
    teacherAllocations: Map<string, number> // teacherStaffId -> weekly load
  ): TimetableConflict[] {
    const conflicts: TimetableConflict[] = [];

    // Check existing slots for clashes at same dayOfWeek & periodId
    for (const existing of existingSlots) {
      if (existing.id === slot.id) continue;
      if (existing.dayOfWeek === slot.dayOfWeek && existing.periodId === slot.periodId) {
        // Teacher double booking across any class/campus
        if (existing.teacherStaffId === slot.teacherStaffId) {
          conflicts.push({
            type: 'TEACHER_DOUBLE_BOOKING',
            severity: 'HARD',
            message: `Teacher ${slot.teacherStaffId} is already booked at this period in another stream.`,
          });
        }

        // Room clash
        if (slot.roomId && existing.roomId && existing.roomId === slot.roomId) {
          conflicts.push({
            type: 'ROOM_CLASH',
            severity: 'HARD',
            message: `Room ${slot.roomId} is already occupied at this period.`,
          });
        }

        // Class stream clash (unless split group codes differ)
        if (existing.classSectionId === slot.classSectionId) {
          const sameSplit = existing.splitGroupCode && slot.splitGroupCode && existing.splitGroupCode === slot.splitGroupCode;
          if (!sameSplit) {
            conflicts.push({
              type: 'CLASS_CLASH',
              severity: 'HARD',
              message: `Class stream ${slot.classSectionId} already has a lesson at this period.`,
            });
          }
        }
      }
    }

    // Teacher workload soft check (TSC benchmark > 27 periods/week)
    const currentLoad = (teacherAllocations.get(slot.teacherStaffId) || 0) + 1;
    if (currentLoad > 27) {
      conflicts.push({
        type: 'WORKLOAD_WARNING',
        severity: 'SOFT',
        message: `Teacher ${slot.teacherStaffId} weekly workload exceeds recommended TSC limit of 27 periods (currently ${currentLoad}).`,
      });
    }

    return conflicts;
  }
}
