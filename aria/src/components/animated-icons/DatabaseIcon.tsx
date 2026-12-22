import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface DatabaseIconProps extends AnimatedIconProps {}

export function DatabaseIcon(props: DatabaseIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="database"
            markup={"<ellipse class=\"db-t\" style=\"--d:.2s\" cx=\"12\" cy=\"6\" rx=\"7.5\" ry=\"3\"/><path class=\"db-b\" style=\"--d:.1s\" d=\"M4.5 6v6c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3V6\"/><path class=\"db-m ac\" d=\"M4.5 12v6c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3v-6\"/>"}
        />
    );
}
