export type EducationLevel = 'PRE_PRIMARY' | 'LOWER_PRIMARY' | 'UPPER_PRIMARY' | 'JUNIOR_SCHOOL' | 'SENIOR_SCHOOL';
export type PeriodType = 'LESSON' | 'ASSEMBLY' | 'BREAK' | 'LUNCH' | 'PREP_GAMES';
export type RoomType = 'HOMEROOM' | 'SCIENCE_LAB' | 'COMPUTER_LAB' | 'WORKSHOP' | 'HALL';
export type TimetableStatus = 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';

export interface BellSchedule {
  id: string;
  schoolId: string;
  campusId: string;
  name: string;
  educationLevel: EducationLevel;
  isDefault: boolean;
}

export interface TimetablePeriod {
  id: string;
  bellScheduleId: string;
  periodOrder: number;
  code: string;
  periodType: PeriodType;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
}

export interface TimetableRoom {
  id: string;
  schoolId: string;
  campusId: string;
  code: string;
  name: string;
  roomType: RoomType;
  capacity: number;
}

export interface TimetableSlot {
  id: string;
  timetableId: string;
  dayOfWeek: number;
  periodId: string;
  classSectionId: string;
  subjectId: string;
  teacherStaffId: string;
  roomId?: string;
  isDoublePeriodContinuation: boolean;
  splitGroupCode?: string;
}

export interface TimetableConflict {
  type: 'TEACHER_DOUBLE_BOOKING' | 'CLASS_CLASH' | 'ROOM_CLASH' | 'MOE_REGULATION' | 'WORKLOAD_WARNING';
  severity: 'HARD' | 'SOFT';
  message: string;
  details?: any;
}
