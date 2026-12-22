import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface InsightIconProps extends AnimatedIconProps {}

export function InsightIcon(props: InsightIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="insight"
            markup={"<path class=\"in-b\" d=\"M5 20v-5\"/><path class=\"in-b\" style=\"--d:.12s\" d=\"M10.5 20v-9\"/><path class=\"in-b\" style=\"--d:.24s\" d=\"M16 20v-7\"/><path class=\"in-b\" style=\"--d:.36s\" d=\"M21 20v-10\"/><path class=\"in-l ac dr\" pathLength=\"1\" d=\"m3.5 10 5-4.5 4 3 6-5\"/><circle class=\"in-d fa\" cx=\"18.5\" cy=\"3.5\" r=\"1.5\"/>"}
        />
    );
}
