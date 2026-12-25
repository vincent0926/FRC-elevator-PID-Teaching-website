import{b as e,k as t}from"./store-DWj0PSiI.js";import{u as n}from"./index-Ch_L2dCj.js";import{s as r}from"./units-CzHm2MqJ.js";import{n as i}from"./rev-BqFNIDBP.js";var a=t(),o=e();function s({value:e}){let t=(0,a.useRef)(null),n=(0,a.useRef)(e);return(0,a.useEffect)(()=>{if(n.current===e)return;n.current=e;let r=t.current;r&&(r.classList.remove(`flash`),r.offsetWidth,r.classList.add(`flash`))},[e]),(0,o.jsx)(`span`,{ref:t,children:e})}var c={calc:{label:n(`模型算得準`,`The model gets it right`),tag:`MODEL`,short:n(`算`,`calc`),what:n(`只跟規格有關（馬達型號、齒比、半徑），規格對就對。上機後通常差 10% 以內，SysId 用來確認。`,`Depends only on specs (motor model, gear ratio, radius); right specs, right value. On the robot it’s usually within 10%; SysId confirms it.`)},calcThenMeasure:{label:n(`模型給起點，要用 SysId／日誌修正`,`The model gives a start; correct it with SysId / logs`),tag:`MODEL → SYSID`,short:n(`算＋量`,`calc + measure`),what:n(`公式對，但要用到估計的東西（質量、等效質量）。理論值只是初始值，上機後用 SysId 或 2F 日誌鑑別出真的值。`,`The formula is right but uses estimates (mass, equivalent mass). The theory value is only a starting point; identify the real value with SysId or 2F logs on the robot.`)},measure:{label:n(`一定要量`,`Must be measured`),tag:`MEASURED / SYSID`,short:n(`量`,`measure`),what:n(`公式算不出來（摩擦、實際重量），或是規格表不會告訴你。只能上機、用 SysId 或拿工具量。`,`No formula gives it (friction, real weight), or the spec sheet won’t tell you. Only the robot, SysId or a tool can measure it.`)},tune:{label:n(`閉迴路調參`,`Closed-loop tuning`),tag:`TUNED`,short:n(`調`,`tune`),what:n(`回授增益沒有公式解，要在真的機器上調、用日誌驗證。網站給的是保守的起始值。`,`Feedback gains have no formula; tune them on the real robot and verify with logs. The site gives conservative starting values.`)},constraint:{label:n(`自己設的限制`,`Limits you choose`),tag:`CONSTRAINT`,short:n(`限制`,`limit`),what:n(`不是機構的性質，是你選的速度、加速度、電流上限：表現和安全、電池之間的取捨。`,`Not a property of the mechanism: the speed, acceleration and current limits you pick, trading off performance against safety and battery.`)}},l=[{name:`kV`,kind:`calc`,how:n(`kV = G / (r·Kv)：只要齒比、半徑、馬達型號`,`kV = G / (r·Kv): only needs gear ratio, radius and motor model`),measure:n(`2F 日誌的等速段、SysId 準靜態。差超過 20% 先懷疑齒比或半徑填錯`,`Constant-velocity sections of 2F logs, SysId quasistatic. If it’s off by more than 20%, suspect a wrong gear ratio or radius first`),where:n(`1F 算、2F 驗證`,`1F calc, 2F verify`)},{name:`kG`,kind:`calcThenMeasure`,how:n(`kG = (m_G·g − F配重)·r/G · R/(n·kT)，m_G = Σmᵢkᵢ`,`kG = (m_G·g − F_counterweight)·r/G · R/(n·kT), m_G = Σmᵢkᵢ`),measure:n(`2F 日誌的靜止保持段（回授一直偏同一邊就是 kG 不對）、SysId。質量要用磅秤秤，不要估`,`Holding sections of 2F logs (feedback always pushing the same way means kG is wrong), SysId. Weigh the mass on a scale; don’t guess`),where:n(`1F 算、2F 修正`,`1F calc, 2F correct`)},{name:`kA`,kind:`calcThenMeasure`,how:n(`kA = m_A·r·R/(G·n·kT)，m_A = Σmᵢkᵢ²（串級式等效質量）`,`kA = m_A·r·R/(G·n·kT), m_A = Σmᵢkᵢ² (cascade equivalent mass)`),measure:n(`2F 日誌的加減速段、SysId 動態測試。最難量準，差 30% 內都算正常`,`Accel/decel sections of 2F logs, SysId dynamic test. Hardest to measure; within 30% is normal`),where:n(`1F 算、2F 修正`,`1F calc, 2F correct`)},{name:`kS`,kind:`measure`,how:n(`靜摩擦：滑軌、軸承、鏈條鬆緊決定，公式算不出來`,`Static friction: set by the slides, bearings and chain tension; no formula for it`),measure:n(`4F 兩點法（剛好往上爬、剛好往下滑的電壓，差的一半就是 kS）、SysId 準靜態、2F 日誌（往上往下回授正負相反）`,`4F two-point method (half the difference between just-climbing and just-sliding voltages is kS), SysId quasistatic, 2F logs (feedback flips sign between up and down)`),where:n(`4F 兩點法、2F 量；量到填回 1F`,`4F two-point method, 2F; enter the measured value back in 1F`)},{name:`kP`,kind:`tune`,how:n(`起始值：「誤差 1 公分要給幾伏特」× 100。前饋準的話不用大`,`Starting value: “volts per 1 cm of error” × 100. With good feedforward it doesn’t need to be big`),measure:n(`沒有量測值。看 2F 日誌到位快不快、會不會抖，3F 模擬先試`,`No measured value. Check in 2F logs whether it arrives quickly and whether it jitters; try it in the 3F sim first`),where:n(`1F 起始值、2F／3F 調`,`1F starting value, 2F / 3F tune`)},{name:`kI`,kind:`tune`,how:n(`預設 0。穩態誤差先修 kG，不要用 kI 補（會積分飽和）`,`Default 0. Fix steady-state error with kG first, not kI (it winds up)`),measure:`—`,where:n(`3F 情境「為什麼不用 kI」`,`3F scenario “Why not kI”`)},{name:`kD`,kind:`tune`,how:n(`預設 0。到位後衝過頭才加，太大會放大雜訊`,`Default 0. Add it only if it overshoots on arrival; too big amplifies noise`),measure:n(`看 2F 日誌到位段的超調和電壓抖動`,`Look at overshoot and voltage jitter in the arrival section of 2F logs`),where:n(`2F 建議、3F 情境`,`2F advice, 3F scenarios`)},{name:n(`巡航速度`,`Cruise velocity`),kind:`constraint`,how:n(`上限 = (計算電壓 − kG − kS) / kV，預設取 75%（經驗上留的餘裕，不是最佳值）；kS 沒量時是不含摩擦的理論上限`,`Limit = (calculation voltage − kG − kS) / kV, using 75% by default (a rule-of-thumb margin, not an optimum); without a measured kS it’s the friction-free theoretical limit`),measure:n(`上限是算的；要多快是你決定的。3F 看有沒有電壓飽和、跟隨誤差大不大，上機照 4F 從 25% 慢慢加`,`The limit is calculated; how fast you go is your call. Check for voltage saturation and tracking error in 3F, and on the robot start at 25% per 4F and increase slowly`),where:n(`1F 算上限、3F 穩健性測試`,`1F limit, 3F robustness test`)},{name:n(`加速度`,`Acceleration`),kind:`constraint`,how:n(`上限受 Stator 電流限制和電壓決定，預設取 75%（經驗值，不是最佳值）`,`The limit is set by the stator current limit and voltage, using 75% by default (rule of thumb, not an optimum)`),measure:n(`上限是算的；觸發電流限制就是太快。上機一樣從 25% 慢慢加`,`The limit is calculated; hitting the current limit means too fast. On the robot, also start at 25% and increase slowly`),where:n(`1F 算上限、3F 模擬`,`1F limit, 3F sim`)}],u=[{name:n(`馬達型號、數量`,`Motor model, count`),kind:`calc`,how:n(`看機器人上裝的是什麼`,`Whatever is on the robot`),measure:n(`—（FOC 有沒有開也要跟程式一致）`,`— (FOC on or off must match the code too)`),where:n(`1F 填`,`1F input`)},{name:n(`齒比`,`Gear ratio`),kind:`calc`,how:n(`齒輪箱規格或數齒數相乘`,`Gearbox spec, or multiply the tooth counts`),measure:n(`手轉鼓輪一圈數馬達轉幾圈可以驗證`,`Turn the drum once by hand and count motor turns to verify`),where:n(`1F 填`,`1F input`)},{name:n(`鼓輪／鏈輪半徑`,`Drum / sprocket radius`),kind:`calc`,how:n(`鏈輪用節圓直徑（規格表）除以 2，不是外徑；皮帶輪同理`,`For sprockets use the pitch diameter (spec sheet) ÷ 2, not the outer diameter; same for pulleys`),measure:n(`單元零第 2 步：程式讀的距離跟捲尺量的比，差很多就是半徑或齒比錯`,`Unit 0 step 2: compare the distance the code reads with a tape measure; a big difference means the radius or gear ratio is wrong`),where:n(`1F 填、4F 單元零驗證`,`1F input, 4F unit 0 verify`)},{name:n(`各級質量、負載`,`Stage masses, load`),kind:`measure`,how:n(`一定要秤：CAD 常常少算螺絲、線材、護板`,`Must be weighed: CAD often misses screws, wiring and panels`),measure:n(`拆下來用磅秤，或整台用行李秤吊`,`Take it apart and use a scale, or hang the whole thing from a luggage scale`),where:n(`1F 填`,`1F input`)},{name:n(`配重／定力彈簧的力`,`Counterweight / constant-force spring force`),kind:`measure`,how:n(`規格表的力常常不準，而且隨行程變化`,`Spec sheet forces are often off and change over the travel`),measure:n(`用彈簧秤拉，在幾個高度各量一次`,`Pull with a spring scale and measure at several heights`),where:n(`1F 填`,`1F input`)},{name:n(`行程`,`Travel`),kind:`measure`,how:n(`鼓輪線位移（第一級），不是最上層高度`,`Drum rope displacement (first stage), not the top height`),measure:n(`捲尺量，軟體上下限要設在它內側`,`Measure with a tape; set the soft limits inside it`),where:n(`1F 填、4F 單元零`,`1F input, 4F unit 0`)},{name:n(`Stator 電流限制、計算電壓`,`Stator current limit, calculation voltage`),kind:`constraint`,how:n(`保護馬達、預留電池壓降的取捨（常用 40–80 A、10–11 V）`,`A trade-off between protecting the motor and leaving room for battery sag (commonly 40–80 A, 10–11 V)`),measure:`—`,where:n(`1F 填、3F 馬達控制器`,`1F input, 3F motor controller`)}];n(`巡航速度`,`Cruise velocity`),n(`加速度`,`Acceleration`);var d=(()=>{let e=new Uint32Array(256);for(let t=0;t<256;t++){let n=t;for(let e=0;e<8;e++)n=n&1?3988292384^n>>>1:n>>>1;e[t]=n>>>0}return e})();function f(e){let t=4294967295;for(let n=0;n<e.length;n++)t=d[(t^e[n])&255]^t>>>8;return(t^4294967295)>>>0}function p(e){return{time:e.getHours()<<11|e.getMinutes()<<5|Math.floor(e.getSeconds()/2),date:e.getFullYear()-1980<<9|e.getMonth()+1<<5|e.getDate()}}function m(e,t=new Date){let n=new TextEncoder,{time:r,date:i}=p(t),a=[],o=[],s=0;for(let t of e){let e=n.encode(t.path),c=typeof t.content==`string`?n.encode(t.content):t.content,l=f(c),u=new Uint8Array(30+e.length+c.length),d=new DataView(u.buffer);d.setUint32(0,67324752,!0),d.setUint16(4,20,!0),d.setUint16(6,2048,!0),d.setUint16(8,0,!0),d.setUint16(10,r,!0),d.setUint16(12,i,!0),d.setUint32(14,l,!0),d.setUint32(18,c.length,!0),d.setUint32(22,c.length,!0),d.setUint16(26,e.length,!0),d.setUint16(28,0,!0),u.set(e,30),u.set(c,30+e.length);let p=new Uint8Array(46+e.length),m=new DataView(p.buffer);m.setUint32(0,33639248,!0),m.setUint16(4,20,!0),m.setUint16(6,20,!0),m.setUint16(8,2048,!0),m.setUint16(10,0,!0),m.setUint16(12,r,!0),m.setUint16(14,i,!0),m.setUint32(16,l,!0),m.setUint32(20,c.length,!0),m.setUint32(24,c.length,!0),m.setUint16(28,e.length,!0),m.setUint32(42,s,!0),p.set(e,46),a.push(u),o.push(p),s+=u.length}let c=o.reduce((e,t)=>e+t.length,0),l=new Uint8Array(22),u=new DataView(l.buffer);u.setUint32(0,101010256,!0),u.setUint16(8,e.length,!0),u.setUint16(10,e.length,!0),u.setUint32(12,c,!0),u.setUint32(16,s,!0);let d=new Uint8Array(s+c+22),m=0;for(let e of[...a,...o,l])d.set(e,m),m+=e.length;return d}var h=`package frc.robot.subsystems.elevator;

import static edu.wpi.first.units.Units.Second;
import static edu.wpi.first.units.Units.Seconds;
import static edu.wpi.first.units.Units.Volts;

import edu.wpi.first.math.filter.Debouncer;
import edu.wpi.first.wpilibj.Alert;
import edu.wpi.first.wpilibj.Alert.AlertType;
import edu.wpi.first.wpilibj.DriverStation;
import edu.wpi.first.wpilibj.Timer;
import edu.wpi.first.wpilibj2.command.Command;
import edu.wpi.first.wpilibj2.command.SubsystemBase;
import edu.wpi.first.wpilibj2.command.sysid.SysIdRoutine;
import org.littletonrobotics.junction.Logger;

/**
 * 電梯子系統。除了移動之外，負責單元零第 4 步的保護：
 * 跟隨誤差過大或失速（有電流、沒速度）持續一段時間就停止，直到 Disable 後重新 Enable。
 *
 * <p>這只是程式保護，不能取代 Driver Station 的 Disable 與急停。
 */
public class Elevator extends SubsystemBase {
  private static final double MAX_FOLLOWING_ERROR_METERS = 0.10;
  private static final double STALL_CURRENT_AMPS = 50.0;
  private static final double STALL_VELOCITY = 0.02;
  private static final double FAULT_TIME_SEC = 0.3;
  // TODO 依行程修改：SysId 測試到這兩個高度就自動停（留足夠的煞車距離）
  private static final double SYSID_MIN_METERS = 0.10;
  private static final double SYSID_MAX_METERS = 1.05;
  // 歸零：用很小的電壓往下碰擋，電流升高而且停住就是到底了
  private static final double HOMING_VOLTS = -1.0;
  // 要比 −1 V 堵轉的電流（1 V ÷ 馬達電阻）小：Kraken X60 約 30 A、Falcon 500 約 21 A、NEO 只有約 9 A
  private static final double HOMING_STALL_AMPS = 18.0;
  /** 要連續停住這麼久才算到底：剛給電還沒動的那一瞬間也是「有電流、沒速度」 */
  private static final double HOMING_STALL_SEC = 0.15;
  private static final double HOMING_TIMEOUT_SEC = 3.0;

  private final ElevatorIO io;
  private final ElevatorIOInputsAutoLogged inputs = new ElevatorIOInputsAutoLogged();
  private final Alert disconnected = new Alert("電梯馬達沒有連線", AlertType.kError);
  private final Alert tripped = new Alert("電梯保護觸發：已停止，Disable 後重新 Enable 才會解除", AlertType.kError);
  private final Alert softLimitsLost = new Alert("軟體限位沒有恢復：電梯停止，會一直重試到成功", AlertType.kError);
  private final Alert homingWrongWay = new Alert("歸零時電梯往上跑：馬達方向設反了，先做單元零第 2 步", AlertType.kError);

  private double goalMeters = 0.0;
  private double faultSince = Double.NaN;
  private boolean safetyStopped = false;
  /** 正在執行位置指令（Motion Magic）。沒有指令時控制器回報的參考位置是 0，不能拿來比跟隨誤差 */
  private boolean goalActive = false;
  /** 開迴路動作中（SysId、歸零） */
  private boolean openLoopActive = false;
  /** 歸零後軟體限位沒寫回去：一直停住並重試，成功才解除 */
  private boolean softLimitsDisabled = false;
  private final Debouncer hardStop = new Debouncer(HOMING_STALL_SEC);
  private boolean atHardStop = false;
  private final SysIdRoutine sysId;

  public Elevator(ElevatorIO io) {
    this.io = io;
    // 單元二：電梯行程短，步階電壓和 ramp 都比預設小；每個測試最多 5 秒
    sysId =
        new SysIdRoutine(
            new SysIdRoutine.Config(
                Volts.per(Second).of(0.5),
                Volts.of(3.0),
                Seconds.of(5.0),
                state -> Logger.recordOutput("Elevator/SysIdState", state.toString())),
            new SysIdRoutine.Mechanism(
                voltage -> {
                  if (!safetyStopped) io.setVoltage(voltage.in(Volts));
                },
                null, // 用 AdvantageKit 記錄，不用 SysId 自己的 log
                this));
  }

  @Override
  public void periodic() {
    io.updateInputs(inputs);
    Logger.processInputs("Elevator", inputs);
    disconnected.set(!inputs.connected);
    atHardStop =
        hardStop.calculate(
            openLoopActive && Math.abs(inputs.statorCurrentAmps) > HOMING_STALL_AMPS && Math.abs(inputs.velocityMetersPerSec) < 0.01);

    if (DriverStation.isDisabled()) {
      safetyStopped = false;
      faultSince = Double.NaN;
      goalMeters = inputs.positionMeters;
      // Disable 時取消位置指令：不然重新 Enable 時馬達控制器會自己繼續跑上一個目標
      if (goalActive) io.stop();
      goalActive = false;
    }
    if (softLimitsDisabled && !openLoopActive) softLimitsDisabled = !io.setSoftLimitsEnabled(true);
    softLimitsLost.set(softLimitsDisabled && !openLoopActive);
    if (softLimitsDisabled && !openLoopActive) safetyStopped = true;

    // SysId、歸零用開迴路電壓，還沒下指令時也沒有軌跡可以比：只檢查失速
    boolean followingBad = goalActive && Math.abs(inputs.closedLoopReferenceMeters - inputs.positionMeters) > MAX_FOLLOWING_ERROR_METERS;
    boolean stalled = Math.abs(inputs.statorCurrentAmps) > STALL_CURRENT_AMPS && Math.abs(inputs.velocityMetersPerSec) < STALL_VELOCITY;
    if (DriverStation.isEnabled() && (followingBad || stalled)) {
      if (Double.isNaN(faultSince)) faultSince = Timer.getFPGATimestamp();
      if (Timer.getFPGATimestamp() - faultSince > FAULT_TIME_SEC) safetyStopped = true;
    } else {
      faultSince = Double.NaN;
    }
    tripped.set(safetyStopped);
    if (safetyStopped) io.stop();

    Logger.recordOutput("Elevator/GoalMeters", goalMeters);
    Logger.recordOutput("Elevator/SafetyStopped", safetyStopped);
  }

  public void setGoal(double meters) {
    goalMeters = meters;
    if (safetyStopped) return;
    goalActive = true;
    io.setPosition(meters);
  }

  public double getPositionMeters() {
    return inputs.positionMeters;
  }

  private boolean homingStalled() {
    return atHardStop;
  }

  /** 歸零時往上跑超過 5 cm/s：方向設反了 */
  private boolean movingUp() {
    return inputs.velocityMetersPerSec > 0.05;
  }

  public boolean atGoal(double toleranceMeters) {
    return Math.abs(goalMeters - inputs.positionMeters) < toleranceMeters;
  }

  /** 移到指定高度，到位（±1 cm）後結束。 */
  public Command moveTo(double meters) {
    return runOnce(() -> setGoal(meters)).andThen(run(() -> {}).until(() -> atGoal(0.01))).withName("Elevator.moveTo");
  }

  /**
   * 錄調參日誌用的測試動作（單元一）：上、下、停都要有，kG 和 kS 才分得開。
   * 每次到位後停 2 秒。第一次請先把 Motion Magic 速度與加速度降到 25%。
   */
  public Command tuningRoutine(double travelMeters) {
    double[] fractions = {0.2, 0.75, 0.2, 0.5, 0.05};
    Command c = runOnce(() -> {});
    for (double f : fractions) {
      c = c.andThen(moveTo(f * travelMeters).withTimeout(4.0)).andThen(run(() -> {}).withTimeout(2.0));
    }
    return c.withName("Elevator.tuningRoutine");
  }

  /**
   * 歸零（單元零第 3 步）：開機時的位置不一定是 0。
   * 關掉軟體限位、用 −1 V 慢慢往下，電流超過 HOMING_STALL_AMPS 而且停住 0.15 秒就是碰到硬擋，把位置設成 0。
   * 3 秒內沒碰到就放棄、不改位置（Dashboard 會看到這個指令被中斷）。
   *
   * <p>一定要先做完單元零第 2 步（確認正電壓往上）。方向設反時電梯會往上跑，
   * 這裡偵測到往上的速度就立刻停、不改位置；保護觸發時也一樣。
   */
  public Command homeCommand() {
    return run(() -> {
          if (!safetyStopped) io.setVoltage(HOMING_VOLTS);
        })
        .until(() -> safetyStopped || movingUp() || homingStalled())
        .beforeStarting(
            () -> {
              openLoopActive = true;
              goalActive = false;
              homingWrongWay.set(false);
              softLimitsDisabled = true;
              io.setSoftLimitsEnabled(false);
            })
        .finallyDo(
            interrupted -> {
              io.stop();
              homingWrongWay.set(movingUp());
              // 只有真的碰到底才把位置設成 0
              if (!interrupted && !safetyStopped && !movingUp() && homingStalled()) {
                io.resetPosition(0.0);
                goalMeters = 0.0;
              }
              softLimitsDisabled = !io.setSoftLimitsEnabled(true);
              openLoopActive = false;
            })
        .withTimeout(HOMING_TIMEOUT_SEC)
        .withName("Elevator.home");
  }

  /**
   * SysId 準靜態測試（單元二）：電壓每秒加 0.5 V，量 kS、kG、kV。
   * 往上的測試從靠近底部開始、往下的從靠近頂部開始；接近行程兩端會自動停。
   * 綁在 whileTrue，放開按鈕就停。
   */
  public Command sysIdQuasistatic(SysIdRoutine.Direction direction) {
    return sysIdCommand(sysId.quasistatic(direction), direction);
  }

  /** SysId 動態測試（單元二）：直接給 3 V，量 kA。 */
  public Command sysIdDynamic(SysIdRoutine.Direction direction) {
    return sysIdCommand(sysId.dynamic(direction), direction);
  }

  private Command sysIdCommand(Command test, SysIdRoutine.Direction direction) {
    boolean up = direction == SysIdRoutine.Direction.kForward;
    return test.until(() -> up ? inputs.positionMeters > SYSID_MAX_METERS : inputs.positionMeters < SYSID_MIN_METERS)
        .beforeStarting(
            () -> {
              openLoopActive = true;
              goalActive = false;
            })
        .finallyDo(
            () -> {
              openLoopActive = false;
              io.stop();
            })
        .withName("Elevator.sysId");
  }
}
`,g=`package frc.robot.subsystems.elevator;

import org.littletonrobotics.junction.AutoLog;

/**
 * 電梯硬體介面（隊上 IO 架構）。
 *
 * <p>所有長度單位都是公尺，座標為「鼓輪線位移」（第一級）。欄位名稱就是日誌裡的名稱：
 * AdvantageKit 會記成 /Elevator/PositionMeters 等，網站的欄位對應會自動認得。
 */
public interface ElevatorIO {
  @AutoLog
  class ElevatorIOInputs {
    public boolean connected = false;
    public double positionMeters = 0.0;
    public double velocityMetersPerSec = 0.0;
    /** Motion Magic 目前的參考位置（不是最終目標），調參分析用 */
    public double closedLoopReferenceMeters = 0.0;
    public double closedLoopReferenceSlopeMetersPerSec = 0.0;
    public double appliedVolts = 0.0;
    public double statorCurrentAmps = 0.0;
    public double supplyVoltage = 0.0;
    /** 回授輸出 P + I + D（V）。網站看它偏哪一邊來判斷前饋準不準 */
    public double closedLoopOutputVolts = 0.0;
    /** 前饋輸出 kS + kG + kV + kA（V）＝ 閉迴路總輸出 − 回授 */
    public double closedLoopFeedForwardVolts = 0.0;
  }

  default void updateInputs(ElevatorIOInputs inputs) {}

  /** Motion Magic 移動到指定高度（m）。 */
  default void setPosition(double meters) {}

  /** 開迴路電壓（歸零、方向測試用，請用很小的電壓）。 */
  default void setVoltage(double volts) {}

  default void stop() {}

  /** 把目前位置設成指定高度（歸零用）。 */
  default void resetPosition(double meters) {}

  /**
   * 暫時開關軟體限位（歸零時要關掉，不然開機位置不對時會被擋住）。
   *
   * @return 設定有沒有成功寫進馬達控制器
   */
  default boolean setSoftLimitsEnabled(boolean enabled) {
    return true;
  }
}
`;function _(e,t,n){let r=RegExp(`(\\b${t}\\s*=\\s*)-?[\\d.]+(\\s*;)`);if(!r.test(e))throw Error(`範例程式裡找不到常數 ${t}`);return e.replace(r,`$1${v(n)}$2`)}var v=e=>{let t=Math.round(e*1e3)/1e3;return Number.isInteger(t)?t.toFixed(1):String(t)},y=e=>Math.min(50,Math.round(e*.8)),b=(e,t)=>Math.min(Math.round(.6/r(e).R),y(t)),x=`package frc.robot.subsystems.elevator;

import com.revrobotics.PersistMode;
import com.revrobotics.REVLibError;
import com.revrobotics.RelativeEncoder;
import com.revrobotics.ResetMode;
import com.revrobotics.spark.SparkBase.ControlType;
import com.revrobotics.spark.SparkClosedLoopController;
import com.revrobotics.spark.SparkLowLevel.MotorType;
import com.revrobotics.spark.SparkMax;
import com.revrobotics.spark.config.SparkBaseConfig.IdleMode;
import com.revrobotics.spark.config.SparkMaxConfig;

/**
 * SPARK MAX 實作（REVLib 2026，MAXMotion 位置控制，閉迴路在 SPARK 上執行）。
 *
 * <p>encoder 的換算係數讓位置是「鼓輪轉幾圈」、速度是 rps，{@link ElevatorRevConfig#METERS_PER_ROTATION} 負責換成公尺。
 * 參數的最終依據是 {@link ElevatorRevConfig}（由網站產生後 commit）。
 *
 * <p>跟 TalonFX 版不一樣的地方（上機前要知道）：
 * <ul>
 *   <li>SPARK 不回報 P、I、D 與前饋各是多少伏特，所以 {@code closedLoopOutputVolts}、
 *       {@code closedLoopFeedForwardVolts} 一律是 0；網站 2F 會改用「輸出電壓 − 目前參數算的前饋」估回授。
 *   <li>摩擦不對稱時，往下的增益（{@code ElevatorRevConfig.DOWN_*}）沒有自動套用。
 *   <li>REVLib 2026 的電腦模擬（SparkSim）把 kI、kD 當成「每秒」算，實機是每毫秒：這兩個值不要用電腦模擬調。
 *   <li>這份編譯過、也在 REV 的電腦模擬跑過，但沒有在真機上測過：第一次上機用很低的速度、很小的行程，確認方向和單位再放大。
 * </ul>
 */
public class ElevatorIOSparkMax implements ElevatorIO {
  // TODO 依實際接線與機構修改
  private static final int LEADER_ID = 20;
  private static final int FOLLOWER_ID = 21;
  /** SPARK 的 smart current limit（A）：整個電流範圍都有作用，比 TalonFX 的 stator limit 保守一點 */
  private static final int SMART_CURRENT_LIMIT = 60;
  private static final double MIN_METERS = 0.0;
  private static final double MAX_METERS = 1.2;

  private final SparkMax leader = new SparkMax(LEADER_ID, MotorType.kBrushless);
  private final SparkMax follower = new SparkMax(FOLLOWER_ID, MotorType.kBrushless);
  private final RelativeEncoder encoder = leader.getEncoder();
  private final SparkClosedLoopController controller = leader.getClosedLoopController();
  private final SparkMaxConfig config = ElevatorRevConfig.config();
  private boolean connected = true;

  public ElevatorIOSparkMax() {
    config.idleMode(IdleMode.kBrake).smartCurrentLimit(SMART_CURRENT_LIMIT).inverted(false); // TODO 單元零：確認正電壓往上
    config.softLimit
        .forwardSoftLimit(MAX_METERS / ElevatorRevConfig.METERS_PER_ROTATION)
        .forwardSoftLimitEnabled(true)
        .reverseSoftLimit(MIN_METERS / ElevatorRevConfig.METERS_PER_ROTATION)
        .reverseSoftLimitEnabled(true);
    apply(leader, config);

    // 跟隨者不需要閉迴路設定，只要煞車和電流限制
    SparkMaxConfig followerConfig = new SparkMaxConfig();
    followerConfig.idleMode(IdleMode.kBrake).smartCurrentLimit(SMART_CURRENT_LIMIT);
    followerConfig.follow(leader, false); // TODO 依機構確認跟隨方向（兩顆方向相反就改 true）
    apply(follower, followerConfig);
  }

  private void apply(SparkMax motor, SparkMaxConfig cfg) {
    for (int i = 0; i < 3; i++) {
      if (motor.configure(cfg, ResetMode.kResetSafeParameters, PersistMode.kNoPersistParameters) == REVLibError.kOk) return;
    }
    connected = false;
    System.err.println("[Elevator] SPARK " + motor.getDeviceId() + " 設定失敗，檢查 CAN");
  }

  @Override
  public void updateInputs(ElevatorIOInputs inputs) {
    double m = ElevatorRevConfig.METERS_PER_ROTATION;
    double bus = leader.getBusVoltage();
    inputs.connected = connected && bus > 0.0;
    inputs.positionMeters = encoder.getPosition() * m;
    inputs.velocityMetersPerSec = encoder.getVelocity() * m;
    inputs.closedLoopReferenceMeters = controller.getMAXMotionSetpointPosition() * m;
    inputs.closedLoopReferenceSlopeMetersPerSec = controller.getMAXMotionSetpointVelocity() * m;
    inputs.appliedVolts = leader.getAppliedOutput() * bus;
    inputs.statorCurrentAmps = leader.getOutputCurrent();
    inputs.supplyVoltage = bus;
    // SPARK 不回報回授與前饋各是多少伏特
    inputs.closedLoopOutputVolts = 0.0;
    inputs.closedLoopFeedForwardVolts = 0.0;
  }

  @Override
  public void setPosition(double meters) {
    controller.setSetpoint(meters / ElevatorRevConfig.METERS_PER_ROTATION, ControlType.kMAXMotionPositionControl);
  }

  @Override
  public void setVoltage(double volts) {
    leader.setVoltage(volts);
  }

  @Override
  public void stop() {
    leader.stopMotor();
  }

  @Override
  public void resetPosition(double meters) {
    encoder.setPosition(meters / ElevatorRevConfig.METERS_PER_ROTATION);
  }

  @Override
  public boolean setSoftLimitsEnabled(boolean enabled) {
    config.softLimit.forwardSoftLimitEnabled(enabled).reverseSoftLimitEnabled(enabled);
    // 只改限位，不重設其他參數；CAN 忙的時候可能寫不進去，重試幾次，還是失敗就回報讓子系統停下來
    for (int i = 0; i < 3; i++) {
      if (leader.configure(config, ResetMode.kNoResetSafeParameters, PersistMode.kNoPersistParameters) == REVLibError.kOk) return true;
    }
    return false;
  }
}
`,S=`src/main/java/frc/robot/subsystems/elevator`;function C(e,t,n){let r=RegExp(`(\\b${t}\\s*=\\s*)-?\\d+(\\s*;)`);if(!r.test(e))throw Error(`範例程式裡找不到整數常數 ${t}`);return e.replace(r,`$1${Math.round(n)}$2`)}var w=e=>Math.round(e*1e3)/1e3;function T(e,t=new Date){let n=e.mechanism,r=n.stages[n.stages.length-1]?.speedRatio??1,a=n.controlTop?r:1,o=n.travel*a,s=Math.max(.05,o-.02*a),c=x;c=C(c,`SMART_CURRENT_LIMIT`,n.statorCurrentLimit),c=_(c,`MIN_METERS`,0),c=_(c,`MAX_METERS`,s);let l=h;return l=_(l,`SYSID_MIN_METERS`,o*.1),l=_(l,`SYSID_MAX_METERS`,o*.88),l=_(l,`STALL_CURRENT_AMPS`,y(n.statorCurrentLimit)),l=_(l,`HOMING_STALL_AMPS`,b(n.motor,n.statorCurrentLimit)),{entries:[{path:`README.md`,content:`# 電梯子系統：REV SPARK 版（由電梯調參工作站產生）

產生時間：${t.toISOString()}
參數來源：${e.note??e.source}

把 \`src/\` 整個複製到機器人專案（WPILib 2026、REVLib 2026、AdvantageKit）。

> 用 REVLib 2026 編譯過，也在 REV 的模擬器跑過，但**沒有在真機上測過。** 第一次上機用很低的速度、很小的行程，確認方向和單位再放大。
> REVLib 版本不同方法名稱可能不同，以你們專案的版本為準；編譯不過就照錯誤訊息改。

## 已經填好的
- ElevatorRevConfig.java：kS、kV、kA、kG、kP、kI、kD、MAXMotion 巡航速度與加速度、齒比 ${n.gearRatio}、每圈 ${w(2*Math.PI*n.drumRadius*a)} m
- ElevatorIOSparkMax.java：電流限制 ${Math.round(n.statorCurrentLimit)} A、軟體限位 0 – ${w(s)} m、Brake
- Elevator.java：跟隨誤差／失速保護、歸零（homeCommand）、SysId（${w(o*.1)} – ${w(o*.88)} m 之間自動停）。跟 Phoenix 版是同一份

## 一定要自己改（程式裡標了 TODO）
- CAN ID
- 馬達方向（inverted）和跟隨方向（follow 的第二個參數）：照網站 4F 單元零第 2 步確認
- P、I、D 的單位：程式假設 SPARK 的 PID 輸出是工作週期（所以網站的 V 增益除以 12），kI、kD 用毫秒算（kI 再除以 1000、kD 再乘以 1000，照 REV 單位表），上機前確認
- 上機前做完單元零；程式的保護不能取代 Driver Station 的 Disable 與急停

## 跟 Phoenix 版不一樣的地方
- SPARK 不回報 P、I、D 與前饋各是多少伏特：日誌裡 \`ClosedLoopOutputVolts\`、\`ClosedLoopFeedForwardVolts\` 一律是 0，網站 2F 會改用「輸出電壓 − 目前參數算的前饋」估回授，匯入後「機器人上當時的參數」要選對
- REVLib 模擬器把 kI、kD 當成每秒（單位表是每毫秒）：在模擬裡測 kI、kD 結果會差很多，不要拿來調參
- 摩擦不對稱時，往下的增益（ElevatorRevConfig 的 DOWN_*）沒有自動套用
- 沒有 JSON 覆寫參數和 LoggedTunableNumber 即時調參；要改參數就重新產生 ElevatorRevConfig.java 再 commit

## 按鍵綁定範例（RobotContainer）
\`\`\`java
controller.a().onTrue(elevator.moveTo(0.1));
controller.y().onTrue(elevator.moveTo(${w(o*.75)}));
controller.back().onTrue(elevator.homeCommand());
// 測試分支才綁：
controller.povUp().whileTrue(elevator.sysIdQuasistatic(SysIdRoutine.Direction.kForward));
\`\`\`
`},{path:`${S}/Elevator.java`,content:l},{path:`${S}/ElevatorIO.java`,content:g},{path:`${S}/ElevatorIOSparkMax.java`,content:c},{path:`${S}/ElevatorRevConfig.java`,content:i(e,t)}],maxMeters:s}}function E(e,t=new Date){return m(T(e,t).entries,t)}export{m as a,l as c,y as i,s as l,C as n,u as o,_ as r,c as s,E as t};