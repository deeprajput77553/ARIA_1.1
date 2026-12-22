import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface BrainIconProps extends AnimatedIconProps {}

export function BrainIcon(props: BrainIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="brain"
            markup={"<path class=\"bn-l\" d=\"M12 6a3 3 0 0 0-5.6-1.2A3.2 3.2 0 0 0 4.5 9.5a3.2 3.2 0 0 0 .6 4.6 3.2 3.2 0 0 0 3.2 4.4A3 3 0 0 0 12 18z\"/><path class=\"bn-r\" d=\"M12 6a3 3 0 0 1 5.6-1.2 3.2 3.2 0 0 1 1.9 4.7 3.2 3.2 0 0 1-.6 4.6 3.2 3.2 0 0 1-3.2 4.4A3 3 0 0 1 12 18z\"/><circle class=\"bn-s fa\" cx=\"8\" cy=\"10\" r=\"1\"/><circle class=\"bn-s fa\" style=\"--d:.25s\" cx=\"16\" cy=\"9.5\" r=\"1\"/><circle class=\"bn-s fa\" style=\"--d:.5s\" cx=\"12\" cy=\"14\" r=\"1\"/>"}
        />
    );
}
