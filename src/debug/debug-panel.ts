import { formatText, RodGiftState, type SimWorld } from "../sim/index.js";

const ROD_STATES: readonly { readonly value: RodGiftState; readonly label: string }[] = [
  { value: RodGiftState.Inactive, label: "未到期" },
  { value: RodGiftState.Ready, label: "可播放" },
  { value: RodGiftState.WaitMerchant, label: "等待商人" },
  { value: RodGiftState.WaitSlot, label: "等待空格" },
  { value: RodGiftState.Delivered, label: "已送达" },
];

export class DebugPanel {
  private readonly getWorld: () => SimWorld | null;
  private readonly onPlaceBuilding:
    ((kind: "coop" | "barn" | "greenhouse" | "house") => void) | null;
  private readonly root: HTMLDivElement;
  private open = false;
  private timerHandle = 0;

  private readonly statusLine: HTMLDivElement;
  private readonly reasonLine: HTMLDivElement;
  private readonly livestockButtonsHost: HTMLDivElement;
  private readonly itemButtonsHost: HTMLDivElement;
  private readonly satchelButtonsHost: HTMLDivElement;
  private readonly guideMetaLine: HTMLDivElement;
  private readonly rockLine: HTMLDivElement;
  private readonly openingCheckbox: HTMLInputElement;
  private readonly tillCheckbox: HTMLInputElement;
  private readonly plantCheckbox: HTMLInputElement;
  private readonly waterCheckbox: HTMLInputElement;
  private readonly questCheckbox: HTMLInputElement;
  private readonly rodSelect: HTMLSelectElement;
  private readonly restCheckbox: HTMLInputElement;
  private readonly faintCheckbox: HTMLInputElement;
  private readonly stayCheckbox: HTMLInputElement;
  private readonly indoorsCheckbox: HTMLInputElement;

  private builtItemsFor: SimWorld | null = null;

  constructor(
    container: HTMLElement,
    getWorld: () => SimWorld | null,
    onPlaceBuilding: ((kind: "coop" | "barn" | "greenhouse" | "house") => void) | null = null,
  ) {
    this.getWorld = getWorld;
    this.onPlaceBuilding = onPlaceBuilding;

    this.root = document.createElement("div");
    this.root.dataset["debugPanel"] = "true";
    this.root.dataset["debugPanel"] = "true";
    Object.assign(this.root.style, {
      position: "fixed",
      top: "14px",
      left: "14px",
      width: "340px",
      maxHeight: "calc(100vh - 28px)",
      overflowY: "auto",
      padding: "12px 14px",
      borderRadius: "10px",
      background: "rgba(25, 22, 20, 0.92)",
      border: "1px solid #6F5A4B",
      color: "#F6EFE3",
      fontFamily: "system-ui, -apple-system, 'Microsoft YaHei', sans-serif",
      fontSize: "13px",
      lineHeight: "1.45",
      zIndex: "2000",
      display: "none",
      boxShadow: "0 10px 28px rgba(0, 0, 0, 0.45)",
    });

    const header = document.createElement("div");
    Object.assign(header.style, {
      display: "flex",
      justifyContent: "space-between",
      alignItems: "center",
      fontWeight: "700",
      fontSize: "14px",
      marginBottom: "8px",
      paddingBottom: "6px",
      borderBottom: "1px solid rgba(255,255,255,0.14)",
    });
    const title = document.createElement("span");
    title.textContent = "调试 (F1)";
    const closeBtn = this.makeButton("×", () => {
      this.setOpen(false);
    });
    header.append(title, closeBtn);
    this.root.appendChild(header);

    this.statusLine = document.createElement("div");
    this.reasonLine = document.createElement("div");
    this.reasonLine.style.color = "#F3A088";
    this.root.append(this.statusLine, this.reasonLine);

    const row1 = this.makeRow();
    row1.append(
      this.makeButton("+1 小时", () => {
        this.getWorld()?.debug.addHours(1);
      }),
      this.makeButton("睡觉", () => {
        this.getWorld()?.debug.sleepNow();
      }),
      this.makeButton("下个商人日", () => {
        this.getWorld()?.debug.jumpToNextMerchantDay();
      }),
      this.makeButton("下一季", () => {
        const world = this.getWorld();
        if (world !== null) {
          world.debug.setDay(world.day + 28);
        }
      }),
      this.makeButton("灌满水壶", () => {
        this.getWorld()?.debug.fillCan();
      }),
      this.makeButton("放鸡舍", () => {
        this.onPlaceBuilding?.("coop");
      }),
      this.makeButton("放牛棚", () => {
        this.onPlaceBuilding?.("barn");
      }),
      this.makeButton("放温室", () => {
        this.onPlaceBuilding?.("greenhouse");
      }),
      this.makeButton("放木屋", () => {
        this.onPlaceBuilding?.("house");
      }),
    );
    this.livestockButtonsHost = this.makeRow();

    const row2 = this.makeRow();
    row2.append(
      this.makeButton("补满体力", () => {
        this.getWorld()?.debug.fillStamina();
      }),
      this.makeButton("+10 金", () => {
        this.getWorld()?.debug.addGold(10);
      }),
      this.makeButton("-10 金", () => {
        this.getWorld()?.debug.addGold(-10);
      }),
    );

    this.itemButtonsHost = this.makeRow();
    this.satchelButtonsHost = this.makeRow();

    const row3 = this.makeRow();
    row3.append(
      this.makeButton("浇完耕地", () => {
        this.getWorld()?.debug.waterAll();
      }),
      this.makeButton("作物长一步", () => {
        this.getWorld()?.debug.growAllCrops();
      }),
    );

    const divider = document.createElement("hr");
    Object.assign(divider.style, {
      border: "none",
      borderTop: "1px solid rgba(255,255,255,0.14)",
      margin: "10px 0",
    });

    const guideTitle = document.createElement("div");
    guideTitle.textContent = "引导（玩家看不到）";
    guideTitle.style.color = "#CBBBA7";
    guideTitle.style.fontWeight = "600";
    guideTitle.style.marginBottom = "6px";

    const guideRowA = this.makeRow();
    this.openingCheckbox = this.makeCheckbox(guideRowA, "开场已看完", (checked) => {
      this.getWorld()?.debug.setOpeningSeen(checked);
    });
    this.tillCheckbox = this.makeCheckbox(guideRowA, "松土过", (checked) => {
      this.getWorld()?.debug.setQuestTill(checked);
    });
    this.plantCheckbox = this.makeCheckbox(guideRowA, "播种过", (checked) => {
      this.getWorld()?.debug.setQuestPlant(checked);
    });

    const guideRowB = this.makeRow();
    this.waterCheckbox = this.makeCheckbox(guideRowB, "浇水过", (checked) => {
      this.getWorld()?.debug.setQuestWater(checked);
    });
    this.questCheckbox = this.makeCheckbox(guideRowB, "引导已结束", (checked) => {
      this.getWorld()?.debug.setQuestDone(checked);
    });

    const rodRow = this.makeRow();
    const rodLabel = document.createElement("span");
    rodLabel.textContent = "钓竿赠礼：";
    this.rodSelect = document.createElement("select");
    Object.assign(this.rodSelect.style, {
      background: "#2F2823",
      color: "#F6EFE3",
      border: "1px solid #6F5A4B",
      borderRadius: "4px",
      padding: "2px 6px",
    });
    ROD_STATES.forEach((entry) => {
      const opt = document.createElement("option");
      opt.value = entry.value;
      opt.textContent = entry.label;
      this.rodSelect.appendChild(opt);
    });
    this.rodSelect.addEventListener("change", () => {
      const match = ROD_STATES[this.rodSelect.selectedIndex];
      if (match !== undefined) {
        this.getWorld()?.debug.setRodGift(match.value);
      }
      this.rodSelect.blur();
    });
    rodRow.append(rodLabel, this.rodSelect);

    this.guideMetaLine = document.createElement("div");
    this.guideMetaLine.style.color = "#CBBBA7";
    this.guideMetaLine.style.margin = "4px 0";

    const guideRowC = this.makeRow();
    this.restCheckbox = this.makeCheckbox(guideRowC, "休息说明已听", (checked) => {
      this.getWorld()?.debug.setRestTold(checked);
    });
    this.faintCheckbox = this.makeCheckbox(guideRowC, "晕倒提示已看", (checked) => {
      this.getWorld()?.debug.setFaintHintSeen(checked);
    });

    const guideRowD = this.makeRow();
    this.stayCheckbox = this.makeCheckbox(guideRowD, "开局留船", (checked) => {
      this.getWorld()?.debug.setOpeningStay(checked);
    });
    this.indoorsCheckbox = this.makeCheckbox(guideRowD, "在室内", (checked) => {
      this.getWorld()?.debug.setIndoors(checked);
    });

    const guideBtns = this.makeRow();
    guideBtns.append(
      this.makeButton("重播开场", () => {
        this.getWorld()?.debug.replayOpening();
      }),
      this.makeButton("引导完成", () => {
        this.getWorld()?.debug.completeQuest();
      }),
      this.makeButton("引导重置", () => {
        this.getWorld()?.debug.resetQuest();
      }),
      this.makeButton("第8天且100金", () => {
        this.getWorld()?.debug.presetAxeShop();
      }),
    );

    const rockTitle = document.createElement("div");
    rockTitle.textContent = "石块与贝壳";
    rockTitle.style.color = "#CBBBA7";
    rockTitle.style.fontWeight = "600";
    rockTitle.style.margin = "8px 0 6px";
    this.rockLine = document.createElement("div");
    this.rockLine.style.whiteSpace = "pre-wrap";
    this.rockLine.style.marginBottom = "6px";

    const rockX = document.createElement("input");
    rockX.type = "number";
    rockX.value = "19";
    rockX.style.width = "48px";
    const rockY = document.createElement("input");
    rockY.type = "number";
    rockY.value = "19";
    rockY.style.width = "48px";
    const readCell = (): { x: number; y: number } => ({
      x: Number.parseInt(rockX.value, 10),
      y: Number.parseInt(rockY.value, 10),
    });
    const rockRow = this.makeRow();
    rockRow.append(rockX, rockY);
    rockRow.append(
      this.makeButton("发锤子", () => {
        this.getWorld()?.debug.giveItem("hammer", 1);
      }),
      this.makeButton("扇贝", () => {
        this.getWorld()?.debug.giveItem("shell_scallop", 1);
      }),
      this.makeButton("螺贝", () => {
        this.getWorld()?.debug.giveItem("shell_spiral", 1);
      }),
      this.makeButton("珠母贝", () => {
        this.getWorld()?.debug.giveItem("shell_pearl", 1);
      }),
    );
    const rockRowB = this.makeRow();
    rockRowB.append(
      this.makeButton("砸开该格", () => {
        const cell = readCell();
        this.getWorld()?.debug.smashRock(cell);
      }),
      this.makeButton("放扇贝", () => {
        const cell = readCell();
        this.getWorld()?.debug.placeShell(cell, "shell_scallop");
      }),
      this.makeButton("放螺贝", () => {
        const cell = readCell();
        this.getWorld()?.debug.placeShell(cell, "shell_spiral");
      }),
      this.makeButton("放珠母贝", () => {
        const cell = readCell();
        this.getWorld()?.debug.placeShell(cell, "shell_pearl");
      }),
      this.makeButton("清空贝壳", () => {
        this.getWorld()?.debug.clearShells();
      }),
      this.makeButton("刷新贝壳", () => {
        this.getWorld()?.debug.refreshShells();
      }),
    );

    const caveTitle = document.createElement("div");
    caveTitle.textContent = "地洞（第 1–2 层）与漂流";
    caveTitle.style.fontWeight = "700";
    caveTitle.style.marginTop = "6px";

    const caveRowA = this.makeRow();
    caveRowA.append(
      this.makeButton("揭示洞口", () => {
        this.getWorld()?.debug.revealCaveEntrance();
      }),
      this.makeButton("进入地洞1层", () => {
        this.getWorld()?.debug.enterCaveNow();
      }),
      this.makeButton("解锁第2层", () => {
        this.getWorld()?.debug.unlockCaveLayer2();
      }),
      this.makeButton("直达地洞2层", () => {
        this.getWorld()?.debug.enterCaveLayer2Now();
      }),
      this.makeButton("返回地面", () => {
        this.getWorld()?.debug.exitCaveNow();
      }),
      this.makeButton("刷新当日地洞", () => {
        this.getWorld()?.debug.refreshCaveToday();
      }),
    );

    const caveRowB = this.makeRow();
    caveRowB.append(
      this.makeButton("发矿石×10", () => {
        this.getWorld()?.debug.giveItem("cave_ore", 10);
      }),
      this.makeButton("发陶晶×5", () => {
        this.getWorld()?.debug.giveItem("cave_crystal", 5);
      }),
      this.makeButton("赐予铜锤+窑矿", () => {
        this.getWorld()?.debug.grantCopperHammerAndKiln();
      }),
      this.makeButton("发3件碎片", () => {
        const w = this.getWorld();
        if (w !== null) {
          w.debug.giveItem("relic_clay_ball", 1);
          w.debug.giveItem("relic_small_tent", 1);
          w.debug.giveItem("relic_pair_bowls", 1);
        }
      }),
      this.makeButton("重置碎片记录", () => {
        this.getWorld()?.debug.resetFragments();
      }),
      this.makeButton("模拟受击(-12生命)", () => {
        this.getWorld()?.debug.simulateCaveHit(12);
      }),
      this.makeButton("HP -10", () => {
        this.getWorld()?.debug.damageHp(10);
      }),
      this.makeButton("HP 回满", () => {
        this.getWorld()?.debug.fillHp();
      }),
      this.makeButton("体力清零", () => {
        this.getWorld()?.debug.zeroStamina();
      }),
      this.makeButton("摆出 (13,3) 软锁局面", () => {
        this.getWorld()?.debug.setupCaveSoftlockDemo();
      }),
    );

    const caveRowC = this.makeRow();
    caveRowC.append(
      this.makeButton("生成漂流旧物", () => {
        this.getWorld()?.debug.spawnDriftRelicNow();
      }),
      this.makeButton("触发地表异象", () => {
        this.getWorld()?.debug.toggleSurfaceAnomalyNow();
      }),
      this.makeButton("重置商人情境台词", () => {
        this.getWorld()?.debug.resetContextualDialogues();
      }),
    );

    const caveRowD = this.makeRow();
    caveRowD.append(
      this.makeButton("发现全部画门", () => {
        this.getWorld()?.debug.discoverAllPaintedDoors();
      }),
      this.makeButton("重置画门", () => {
        this.getWorld()?.debug.resetPaintedDoors();
      }),
      this.makeButton("开/关鬼打墙", () => {
        const w = this.getWorld();
        if (w !== null) {
          w.debug.setGhostWallActive(!w.ghostWallActive);
        }
      }),
      this.makeButton("1层东扩(19,5)", () => {
        const w = this.getWorld();
        if (w !== null) {
          w.debug.enterCaveNow();
          w.debug.teleportCaveCell({ x: 19, y: 5 });
        }
      }),
      this.makeButton("2层东扩(19,6)", () => {
        const w = this.getWorld();
        if (w !== null) {
          w.debug.enterCaveLayer2Now();
          w.debug.teleportCaveCell({ x: 19, y: 6 });
        }
      }),
    );

    this.root.append(
      row1,
      this.livestockButtonsHost,
      row2,
      this.itemButtonsHost,
      this.satchelButtonsHost,
      row3,
      divider,
      guideTitle,
      guideRowA,
      guideRowB,
      rodRow,
      this.guideMetaLine,
      guideRowC,
      guideRowD,
      guideBtns,
      rockTitle,
      this.rockLine,
      rockRow,
      rockRowB,
      caveTitle,
      caveRowA,
      caveRowB,
      caveRowC,
      caveRowD,
    );
    container.appendChild(this.root);

    window.addEventListener("keydown", this.onGlobalKeyDown);
  }

  public dispose(): void {
    window.removeEventListener("keydown", this.onGlobalKeyDown);
    if (this.timerHandle !== 0) {
      window.clearInterval(this.timerHandle);
      this.timerHandle = 0;
    }
    this.root.remove();
  }

  private readonly onGlobalKeyDown = (event: KeyboardEvent): void => {
    if (event.code === "F1" && !event.repeat) {
      event.preventDefault();
      this.setOpen(!this.open);
    }
  };

  private setOpen(next: boolean): void {
    this.open = next;
    this.root.style.display = next ? "block" : "none";
    if (next) {
      this.refresh();
      if (this.timerHandle === 0) {
        this.timerHandle = window.setInterval(() => {
          this.refresh();
        }, 120);
      }
    } else {
      const active = document.activeElement;
      if (active instanceof HTMLElement && this.root.contains(active)) {
        active.blur();
      }
      if (this.timerHandle !== 0) {
        window.clearInterval(this.timerHandle);
        this.timerHandle = 0;
      }
    }
  }

  private refresh(): void {
    const world = this.getWorld();
    if (!this.open || world === null) {
      return;
    }

    if (this.builtItemsFor !== world) {
      this.builtItemsFor = world;
      this.itemButtonsHost.replaceChildren();
      for (const def of world.catalog.items) {
        this.itemButtonsHost.appendChild(
          this.makeButton(def.name, () => {
            this.getWorld()?.debug.giveItem(def.id, 1);
          }),
        );
      }
    }

    const date = world.dateVisible ? `${world.weekdayLabel} 第 ${world.day} 天` : "日期隐藏";
    const time = formatText("{0:00}:{1:00}", world.hour, world.minute);
    const sites =
      world.buildings.length === 0
        ? "无建筑"
        : world.buildings
            .map(
              (site) =>
                `${site.kind}@${String(site.anchor.x)},${String(site.anchor.y)} ${site.stage}`,
            )
            .join(" | ");
    this.statusLine.textContent = `${date}  ${time} | 体力 ${world.stamina}/${world.staminaMax} | HP ${world.hp}/${world.maxHp} | 金币 ${world.gold} | ${sites}`;
    this.livestockButtonsHost.replaceChildren();
    if (world.home.job !== "none") {
      this.livestockButtonsHost.appendChild(
        this.makeButton(`完成住宅${world.home.job}`, () => {
          this.getWorld()?.debug.finishBuildingJob(world.home.id);
        }),
      );
    }
    for (const site of world.buildings) {
      if (site.job !== "none") {
        this.livestockButtonsHost.appendChild(
          this.makeButton(`完成 ${site.kind} ${site.job}`, () => {
            this.getWorld()?.debug.finishBuildingJob(site.id);
          }),
        );
      }
      if (site.stage !== "built" || (site.kind !== "coop" && site.kind !== "barn")) {
        continue;
      }
      const label = site.kind === "coop" ? "鸡舍" : "牛棚";
      this.livestockButtonsHost.appendChild(
        this.makeButton(`${label} ${site.id} 加干草`, () => {
          this.getWorld()?.debug.addHay(site.id, 8);
        }),
      );
    }

    const reason = world.describe(world.lastReject);
    this.reasonLine.textContent = reason;
    this.reasonLine.style.display = reason.length > 0 ? "block" : "none";

    this.satchelButtonsHost.replaceChildren();
    if (world.bag.equippedPack === null && world.count("satchel") === 0) {
      this.satchelButtonsHost.appendChild(
        this.makeButton("发一个行囊", () => {
          this.getWorld()?.debug.giveItem("satchel", 1);
        }),
      );
    }
    if (world.count("satchel") > 0) {
      this.satchelButtonsHost.appendChild(
        this.makeButton("装备行囊", () => {
          this.getWorld()?.debug.equipPack("satchel");
        }),
      );
    }

    this.openingCheckbox.checked = world.openingSeen;
    this.tillCheckbox.checked = world.questTill;
    this.plantCheckbox.checked = world.questPlant;
    this.waterCheckbox.checked = world.questWater;
    this.questCheckbox.checked = world.questDone;
    this.rodSelect.value = world.rodGift;
    this.restCheckbox.checked = world.restTold;
    this.faintCheckbox.checked = world.faintHintSeen;
    this.stayCheckbox.checked = world.openingStay;
    this.indoorsCheckbox.checked = world.indoors;

    const axeText = world.axeOffered ? "斧头：上架" : "斧头：未上架";
    const dateText = world.dateVisible ? "日期：显示" : "日期：隐藏";
    this.guideMetaLine.textContent = `${axeText} | ${dateText} | 星期：${world.weekdayLabel}`;
    const rocks = world
      .rockCells()
      .map((cell) => `${cell.x},${cell.y}`)
      .join(" ");
    const opened = world
      .smashedRockCells()
      .map((cell) => `${cell.x},${cell.y}`)
      .join(" ");
    const shells = world.beachShells
      .map((shell) => `${shell.itemId}@${shell.x},${shell.y}`)
      .join(" ");
    const hammer = world.hammerOffered ? "锤子：上架" : "锤子：未上架";
    this.rockLine.textContent = `${hammer}\n石块 ${String(world.rockCells().length)}：${rocks}\n已砸开：${opened}\n贝壳：${shells}\n合格沙滩 ${String(world.eligibleSandCount())}`;
  }

  private makeRow(): HTMLDivElement {
    const row = document.createElement("div");
    Object.assign(row.style, {
      display: "flex",
      flexWrap: "wrap",
      gap: "6px",
      marginTop: "6px",
      alignItems: "center",
    });
    return row;
  }

  private makeButton(label: string, onClick: () => void): HTMLButtonElement {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = label;
    Object.assign(btn.style, {
      background: "#3C312B",
      color: "#F6EFE3",
      border: "1px solid #6F5A4B",
      borderRadius: "5px",
      padding: "4px 8px",
      cursor: "pointer",
      fontSize: "12px",
    });
    btn.addEventListener("click", () => {
      onClick();
      this.refresh();
      btn.blur();
    });
    return btn;
  }

  private makeCheckbox(
    host: HTMLElement,
    labelText: string,
    onChange: (checked: boolean) => void,
  ): HTMLInputElement {
    const label = document.createElement("label");
    Object.assign(label.style, {
      display: "inline-flex",
      alignItems: "center",
      gap: "4px",
      cursor: "pointer",
      marginRight: "6px",
    });
    const input = document.createElement("input");
    input.type = "checkbox";
    input.addEventListener("change", () => {
      onChange(input.checked);
      this.refresh();
      input.blur();
    });
    const span = document.createElement("span");
    span.textContent = labelText;
    label.append(input, span);
    host.appendChild(label);
    return input;
  }
}
