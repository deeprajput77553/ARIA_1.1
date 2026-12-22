import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface PaletteIconProps extends AnimatedIconProps {}

export function PaletteIcon(props: PaletteIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="palette"
            markup={"<g class=\"plb\"><path d=\"M12 3a9 9 0 1 0 0 18c1.4 0 2-1 1.5-2.2-.5-1.2.3-2.3 1.7-2.3H17a4 4 0 0 0 4-4C21 6.6 17 3 12 3z\"/></g><circle class=\"pld fa\" cx=\"7.5\" cy=\"11.5\" r=\"1.3\"/><circle class=\"pld fc\" style=\"--d:.15s\" cx=\"10.5\" cy=\"7.5\" r=\"1.3\"/><circle class=\"pld fa\" style=\"--d:.3s\" cx=\"15.5\" cy=\"7.5\" r=\"1.3\"/>"}
        />
    );
}
