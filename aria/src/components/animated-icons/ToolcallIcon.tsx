import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface ToolcallIconProps extends AnimatedIconProps {}

export function ToolcallIcon(props: ToolcallIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="toolcall"
            markup={"<path d=\"M13 6.5h5a3 3 0 0 1 3 3v5a3 3 0 0 1-3 3h-5\"/><circle class=\"x7-d fa\" cx=\"5\" cy=\"12\" r=\"2.2\"/>"}
        />
    );
}
