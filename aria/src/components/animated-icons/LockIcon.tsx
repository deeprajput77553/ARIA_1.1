import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface LockIconProps extends AnimatedIconProps {}

export function LockIcon(props: LockIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="lock"
            markup={"<rect x=\"5\" y=\"11\" width=\"14\" height=\"10\" rx=\"2.5\"/><path class=\"lk-s\" d=\"M8 11V8a4 4 0 0 1 8 0v3\"/><circle class=\"fa\" cx=\"12\" cy=\"16\" r=\"1.3\"/>"}
        />
    );
}
