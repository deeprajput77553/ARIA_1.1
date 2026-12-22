import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface RetryIconProps extends AnimatedIconProps {}

export function RetryIcon(props: RetryIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="retry"
            markup={"<g class=\"x13-g\" style=\"transform-box:view-box;transform-origin:50% 50%\"><path d=\"M12 3.5a8.5 8.5 0 1 0 8.5 8.5\"/><circle class=\"x13-d fa\" cx=\"20.5\" cy=\"12\" r=\"2\"/></g>"}
        />
    );
}
