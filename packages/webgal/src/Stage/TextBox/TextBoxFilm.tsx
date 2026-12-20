import styles from './textboxFilm.module.scss';
import { useEffect } from 'react';
import { useSelector } from 'react-redux';
import { RootState } from '@/store/store';

import { useFontFamily } from '@/hooks/useFontFamily';
import { useTextDelay } from '@/hooks/useTextOptions';
import { WebGAL } from '@/Core/WebGAL';
import { useStageState } from '@/hooks/useStageState';

export const TextBoxFilm = () => {
  const stageState = useStageState();
  const userDataState = useSelector((state: RootState) => state.userData);
  const fontFamily = useFontFamily();
  useEffect(() => {
    const settle = () => {
      document.querySelectorAll('.' + styles.TextBox_textElement_start).forEach((node) => {
        node.className = styles.TextBox_textElement_Settled;
      });
    };
    WebGAL.events.textSettle.on(settle);
    return () => WebGAL.events.textSettle.off(settle);
  }, []);
  const textDelay = useTextDelay(userDataState.optionData.textSpeed);
  const size = userDataState.optionData.textSize * 50 + 200 + '%';

  // 拆字
  const textArray: Array<string> = Array.from(stageState.showText);
  const textElementList = textArray.map((e, index) => {
    const color = stageState.dialogColors?.find((range) => range.raw <= index)?.color || undefined;
    let delay = index * textDelay;
    let prevLength = Array.from(stageState.currentConcatDialogPrev).length;
    if (stageState.currentConcatDialogPrev !== '' && index >= prevLength) {
      delay = delay - prevLength * textDelay;
    }
    if (index < prevLength) {
      return (
        <span
          id={`${delay}`}
          className={styles.TextBox_textElement_Settled}
          key={stageState.currentDialogKey + index}
          style={{ animationDelay: `${delay}ms`, color }}
        >
          {e}
        </span>
      );
    }
    return (
      <span
        id={`${delay}`}
        className={styles.TextBox_textElement_start}
        key={stageState.currentDialogKey + index}
        style={{ animationDelay: `${delay}ms`, color }}
      >
        {e}
      </span>
    );
  });
  return (
    <div id="textBoxMain" className={styles.TextBox_main} style={{ fontFamily }}>
      {/* <div id="miniAvatar" className={styles.miniAvatarContainer}> */}
      {/*   {stageState.miniAvatar !== '' && */}
      {/*     <img className={styles.miniAvatarImg} alt="miniAvatar" src={stageState.miniAvatar}/>} */}
      {/* </div> */}
      {/* {stageState.showName !== '' && */}
      {/*   <div className={styles.TextBox_showName} style={{fontSize: '200%'}}>{stageState.showName}</div>} */}
      <div style={{ fontSize: size }}>{textElementList}</div>
    </div>
  );
};
