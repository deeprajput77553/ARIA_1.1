import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface OrderIconProps extends AnimatedIconProps {}

export function OrderIcon(props: OrderIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="order"
            markup={"<g class=\"or-g\"><path d=\"M6 8h12l1 12H5z\"/><path d=\"M9 8V7a3 3 0 0 1 6 0v1\"/></g><circle class=\"or-w ac\" style=\"stroke-width:1\" cx=\"12\" cy=\"14\" r=\"3\"/><path class=\"or-k ac dr\" pathLength=\"1\" d=\"m9.5 14 2 2 3.5-4\"/>"}
        />
    );
}
