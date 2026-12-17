export const injectionSources = {
  'model-selection': 'modelNotice',
  'time-context': 'timeNotice',
  'runtime-context': 'runtimeNotice',
} as const
export const audiences = ['inherit', 'user', 'model', 'ignore'] as const
export type Audience = typeof audiences[number]
export type InjectionSource = keyof typeof injectionSources
export type InjectionKey = typeof injectionSources[InjectionSource]
export type InjectionNotice = { id: string; source: InjectionSource; text: string; summary?: string }
export type Setting<T> = T | { get(): T | undefined }
export function readSetting<T extends string | number>(value?: Setting<T>) {
  return typeof value === 'object' ? value.get() : value
}
export function injectionSource(source: unknown): InjectionSource | undefined {
  return typeof source === 'string' && Object.hasOwn(injectionSources, source) ? source as InjectionSource : undefined
}
