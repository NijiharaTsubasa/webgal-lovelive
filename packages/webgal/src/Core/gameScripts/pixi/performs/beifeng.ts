import { Container, Sprite, Texture } from 'pixi.js';
import { WebGAL } from '@/Core/WebGAL';
import { registerPerform } from '@/Core/util/pixiPerformManager/pixiPerformManager';
import { installBeifengEffects } from './beifeng/installEffects';
import presets from './beifeng/presets.json';

installBeifengEffects({ engine: WebGAL, register: registerPerform, Container, Sprite, Texture }, presets);
