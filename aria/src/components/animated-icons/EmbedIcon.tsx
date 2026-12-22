import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface EmbedIconProps extends AnimatedIconProps {}

export function EmbedIcon(props: EmbedIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="embed"
            markup={"<circle class=\"em-d fc\" style=\"--x:4.2px;--y:3.6px\" cx=\"5\" cy=\"6\" r=\"1.5\"/><circle class=\"em-d fc\" style=\"--x:-4.2px;--y:4.2px;--d:.1s\" cx=\"19\" cy=\"5\" r=\"1.5\"/><circle class=\"em-d fc\" style=\"--x:4.8px;--y:-3px;--d:.2s\" cx=\"4\" cy=\"17\" r=\"1.5\"/><circle class=\"em-d fc\" style=\"--x:-4.8px;--y:-3.6px;--d:.3s\" cx=\"20\" cy=\"18\" r=\"1.5\"/><circle class=\"em-d fc\" style=\"--x:0px;--y:5.4px;--d:.4s\" cx=\"12\" cy=\"3.5\" r=\"1.5\"/><circle class=\"em-r ac\" style=\"stroke-width:1.2\" cx=\"12\" cy=\"12\" r=\"5\"/><circle class=\"em-c fa\" cx=\"12\" cy=\"12\" r=\"2.2\"/>"}
        />
    );
}
