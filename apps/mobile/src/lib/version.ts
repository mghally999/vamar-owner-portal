/**
 * Update check against GET /api/app/version. The installed version comes from the native build
 * (versionName), so a JavaScript-only update cannot pretend to be a newer install.
 */
import { useQuery } from '@tanstack/react-query';
import * as Application from 'expo-application';
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { API_BASE } from './api';
import { updateStateFor, type UpdateState, type VersionInfo } from './semver';

export type { UpdateState, VersionInfo };

export function installedVersion(): string {
  return Application.nativeApplicationVersion ?? '0.0.0';
}

/**
 * The version Settings shows: the installed build's on a phone; in the web app, which has no
 * native build, the version of the app config it was built from.
 */
export function shownVersion(): string {
  return Application.nativeApplicationVersion ?? Constants.expoConfig?.version ?? '0.1.0';
}

/** Checks once per launch and then hourly; a failed check never blocks the app. */
export function useUpdateState(): UpdateState {
  const q = useQuery({
    queryKey: ['app-version'],
    // The web app is always the deployed version; only installed apps can be out of date.
    enabled: Platform.OS !== 'web',
    queryFn: async () => {
      const res = await fetch(`${API_BASE}/api/app/version`);
      if (!res.ok) throw new Error(`version check ${res.status}`);
      return (await res.json()) as VersionInfo;
    },
    staleTime: 60 * 60_000,
    retry: 1,
  });
  return q.data ? updateStateFor(installedVersion(), q.data) : { kind: 'current' };
}
