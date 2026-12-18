// The Android app's own plugin (android/app/.../KatabaPlugin.java). Only used when running as the APK.
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

export const isNative = () => Capacitor.isNativePlatform();

export interface KatabaPlugin {
  pickFile(o: { mode: 'create' | 'open'; name?: string; mime?: string }): Promise<{ cancelled?: boolean; uri?: string; name?: string }>;
  hasAccess(o: { uri: string }): Promise<{ access: boolean }>;
  readText(o: { uri: string }): Promise<{ text: string }>;
  writeFile(o: { uri: string; data: string }): Promise<void>;
  startDictation(o: { language: string }): Promise<void>;
  stopDictation(): Promise<void>;
  addListener(e: 'speechPartial' | 'speechFinal', f: (d: { text: string }) => void): Promise<PluginListenerHandle>;
  addListener(e: 'speechError', f: (d: { code: string }) => void): Promise<PluginListenerHandle>;
  addListener(e: 'speechState', f: (d: { listening: boolean }) => void): Promise<PluginListenerHandle>;
}

export const Kataba = registerPlugin<KatabaPlugin>('Kataba');

export async function blobToBase64(blob: Blob): Promise<string> {
  const url: string = await new Promise((ok, fail) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result));
    r.onerror = () => fail(r.error);
    r.readAsDataURL(blob);
  });
  return url.slice(url.indexOf(',') + 1);
}
