export {
  StudentsService,
  type ListStudentsInput,
  type EnrollStudentInput,
  type UpdateStudentInput,
  type LinkGuardianInput,
  type StudentActionMeta,
} from './services/students.service.ts';

export const STUDENTS_CONTRACT = Symbol('STUDENTS_CONTRACT');
