import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface DeliverIconProps extends AnimatedIconProps {}

export function DeliverIcon(props: DeliverIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="deliver"
            markup={"<path d=\"M3.5 20.5h17\"/><g class=\"dv-b\"><rect x=\"5.5\" y=\"11\" width=\"11\" height=\"8.5\" rx=\"1.5\"/><path d=\"M5.5 14.5h11M11 11v3.5\"/></g><circle class=\"dv-c fa\" cx=\"18.5\" cy=\"7\" r=\"3.4\"/><path class=\"dv-k dr\" pathLength=\"1\" style=\"stroke:#fff;stroke-width:1.6\" d=\"m16.9 7 1.2 1.2 2.2-2.4\"/>"}
        />
    );
}
