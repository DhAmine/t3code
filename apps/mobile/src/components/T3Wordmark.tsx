import type { ColorValue } from "react-native";
import Svg, { Path } from "react-native-svg";
import { withUniwind } from "uniwind";

const ThemedPath = withUniwind(Path);

export function T3Wordmark(props: {
  readonly height: number;
  readonly color?: ColorValue;
  readonly colorClassName?: string;
}) {
  return (
    <Svg accessibilityLabel="T3" height={props.height} width={props.height} viewBox="16 16 96 96">
      <ThemedPath
        d="M16 42.6668C16 27.7333 27.7333 16 42.6668 16H58.6668C62.2223 16 64 17.7778 64 21.3333V26.1333C64 45.8668 45.8668 61.8668 26.1333 61.8668H21.3333C17.7778 61.8668 16 60.089 16 56.5333V42.6668ZM72 21.3333C72 17.7778 73.7777 16 77.3333 16H87.4668C101.3333 16 112 27.2 112 41.0667V52.2668C112 55.4667 110.4 57.0667 107.2 57.0667H98.1333C82.6667 57.0667 72 46.4 72 30.9333V21.3333ZM16 75.7332C16 72.5332 17.6 70.9333 20.8 70.9333H29.8667C45.3332 70.9333 56 81.6 56 97.0667V106.6667C56 110.2223 54.2223 112 50.6668 112H40.5333C26.6668 112 16 100.8 16 86.9333V75.7332ZM112 85.3333C112 100.2668 100.2668 112 85.3333 112H69.3333C65.7777 112 64 110.2223 64 106.6667V101.8667C64 82.1333 82.1333 66.1333 101.8667 66.1333H106.6667C110.2223 66.1333 112 67.911 112 71.4668V85.3333Z"
        color={props.color}
        colorClassName={props.colorClassName}
        fill="currentColor"
      />
    </Svg>
  );
}
