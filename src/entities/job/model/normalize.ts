import type { Job } from './types';

type Choice<T> = T | { value: T; label: string };
type ChoiceKey = 'employment_type' | 'english_level' | 'vacancy_languages' | 'work_format' | 'grade';
export type JobResponse = Omit<Job, ChoiceKey> & { [K in ChoiceKey]: Choice<Job[K]> };

function choiceValue<T>(value: Choice<T>): T {
  return value !== null && typeof value === 'object' && 'value' in value
    ? (value as { value: T }).value : value as T;
}

/** Django's ChoiceDisplayMixin returns value/label objects; screens use values. */
export function normalizeJob(job: JobResponse): Job {
  return {
    ...job,
    employment_type: choiceValue(job.employment_type),
    english_level: choiceValue(job.english_level),
    vacancy_languages: choiceValue(job.vacancy_languages),
    work_format: choiceValue(job.work_format),
    grade: choiceValue(job.grade),
  };
}
