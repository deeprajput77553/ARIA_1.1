import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface WifiIconProps extends AnimatedIconProps {}

export function WifiIcon(props: WifiIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="wifi"
            markup={"<path class=\"wf\" style=\"--d:.4s\" d=\"M2.5 9.5a14 14 0 0 1 19 0\"/><path class=\"wf\" style=\"--d:.2s\" d=\"M5.5 13a9.5 9.5 0 0 1 13 0\"/><path class=\"wf ac\" d=\"M8.7 16.3a5 5 0 0 1 6.6 0\"/><circle class=\"fc\" cx=\"12\" cy=\"19.6\" r=\"1.3\"/>"}
        />
    );
}
