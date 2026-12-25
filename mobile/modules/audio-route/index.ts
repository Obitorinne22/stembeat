// The player's «Устройства»: where the sound goes now and Apple's AirPlay / Bluetooth picker
// (ios/AudioRouteModule.swift). Null in Expo Go, on Android and on the web: the sheet then offers the
// phone's Bluetooth settings instead.
import { requireNativeView, requireOptionalNativeModule } from 'expo';
import type { ComponentType } from 'react';
import type { ColorValue, ViewProps } from 'react-native';

export type AudioOutput = { name: string; type: string };

type Native = {
  outputs(): AudioOutput[];
  addListener(event: 'onRouteChange', fn: (e: { outputs: AudioOutput[] }) => void): { remove(): void };
};

export const AudioRoute = requireOptionalNativeModule<Native>('AudioRoute');

type PickerProps = ViewProps & { tint?: ColorValue; activeTint?: ColorValue };

export const RoutePickerView: ComponentType<PickerProps> | null = AudioRoute
  ? requireNativeView<PickerProps>('AudioRoute')
  : null;
