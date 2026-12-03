import { expoClient } from '@better-auth/expo/client';
import * as SecureStore from 'expo-secure-store';
import { createAuthClient } from 'better-auth/react';
import { usernameClient } from 'better-auth/client/plugins';

export const API_BASE_URL = (
  process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000'
).replace(/\/$/, '');

/** 운영 서버가 아니면 그 서버 주소. 버전 옆에 보여 줘서 스테이징 빌드를 운영 앱으로 착각하지 않게 한다. */
export const NON_PROD_SERVER =
  API_BASE_URL === 'https://khsb.vercel.app' ? null : API_BASE_URL.replace(/^https?:\/\//, '');

export const authClient = createAuthClient({
  baseURL: API_BASE_URL,
  plugins: [
    usernameClient(),
    expoClient({
      scheme: 'studyroom',
      storage: SecureStore,
      storagePrefix: 'studyroom',
      cookiePrefix: 'studyroom',
    }),
  ],
});
