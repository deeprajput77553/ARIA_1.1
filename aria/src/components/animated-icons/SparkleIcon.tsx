import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface SparkleIconProps extends AnimatedIconProps {}

export function SparkleIcon(props: SparkleIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="sparkle"
            markup={"<path class=\"sp-b\" d=\"M10 3c.7 4.6 2.4 6.3 7 7-4.6.7-6.3 2.4-7 7-.7-4.6-2.4-6.3-7-7 4.6-.7 6.3-2.4 7-7z\"/><path class=\"sp-s ac\" style=\"--d:.15s\" d=\"M19 14c.3 2 1 2.7 3 3-2 .3-2.7 1-3 3-.3-2-1-2.7-3-3 2-.3 2.7-1 3-3z\"/><path class=\"sp-t ac\" d=\"M18.5 2.5v4M16.5 4.5h4\"/>"}
        />
    );
}
