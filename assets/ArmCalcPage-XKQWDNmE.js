import{b as e,n as t}from"./store-DWj0PSiI.js";import{u as n}from"./index-Ch_L2dCj.js";import{a as r}from"./units-CzHm2MqJ.js";import{h as i,r as a}from"./boot-D6qMtGp0.js";import{t as o}from"./NumberField-DlSR0Ibz.js";import{a as s,c,i as l,l as u,n as d,r as f,s as p}from"./revSubsystemExport-CfUkRPBt.js";import{o as m}from"./flywheel-By5lmiA2.js";import{t as h}from"./format-cXg9VtjE.js";import{t as g}from"./UnsavedNote-BCzXaR_5.js";import{i as _,t as v}from"./rev-BqFNIDBP.js";import{t as y}from"./HelpLink-ogrWX1Dj.js";import{t as b}from"./guideContent-DJ8wfqjY.js";var x=e(),S=180/Math.PI,C=5;function w({m:e,onChange:t,voltsPerDeg:i,onVoltsPerDeg:a}){let s=(n,r)=>t({...e,[n]:r});return(0,x.jsxs)(`form`,{className:`panel`,autoComplete:`off`,onSubmit:e=>e.preventDefault(),children:[(0,x.jsxs)(`fieldset`,{className:`fs`,children:[(0,x.jsx)(`h2`,{className:`h3`,children:n(`馬達`,`Motor`)}),(0,x.jsxs)(`div`,{className:`fields`,children:[(0,x.jsxs)(`label`,{className:`f`,children:[n(`馬達型號`,`Motor model`),(0,x.jsx)(`span`,{className:`inp`,children:(0,x.jsx)(`select`,{value:e.motor,onChange:e=>s(`motor`,e.target.value),children:r.map(e=>(0,x.jsx)(`option`,{value:e.id,children:e.label},e.id))})})]}),(0,x.jsx)(o,{label:n(`馬達數量`,`Motor count`),value:e.motorCount,onChange:e=>s(`motorCount`,Math.round(e)),unit:n(`顆`,`motors`),min:1,max:4,step:1}),(0,x.jsx)(o,{label:n(`Stator 電流限制（每顆）`,`Stator current limit (per motor)`),value:e.statorCurrentLimit,onChange:e=>s(`statorCurrentLimit`,e),unit:`A`,min:1,max:200}),(0,x.jsx)(o,{label:n(`計算用電壓`,`Calculation voltage`),value:e.calcVoltage,onChange:e=>s(`calcVoltage`,e),unit:`V`,min:1,max:13,hint:n(`考慮電池壓降，通常 10–11 V`,`Allowing for battery sag, usually 10–11 V`)}),(0,x.jsx)(o,{label:n(`量到的 kS（靜摩擦）`,`Measured kS (static friction)`),value:e.measuredKs??0,onChange:e=>s(`measuredKs`,e),unit:`V`,min:0,max:6,step:.01,hint:n(`公式算不出來，沒量過填 0。手臂在水平時量：剛好往上轉、剛好往下轉的電壓，差的一半`,`Can’t be calculated; enter 0 if not measured. Measure with the arm horizontal: half the difference between the voltages that just turn it up and just turn it down`)})]})]}),(0,x.jsxs)(`fieldset`,{className:`fs`,children:[(0,x.jsx)(`h2`,{className:`h3`,children:n(`傳動`,`Drivetrain`)}),(0,x.jsxs)(`div`,{className:`fields`,children:[(0,x.jsx)(o,{label:n(`齒比（馬達圈數 : 手臂 1 圈）`,`Gear ratio (motor turns : 1 arm turn)`),value:e.gearRatio,onChange:e=>s(`gearRatio`,e),unit:`: 1`,min:.01,hint:n(`包含齒輪箱和鏈條、皮帶的減速，全部乘起來`,`Include the gearbox and any chain or belt reduction, all multiplied together`)}),(0,x.jsxs)(`label`,{className:`f`,children:[n(`角度感測器`,`Angle sensor`),(0,x.jsx)(`span`,{className:`inp`,children:(0,x.jsxs)(`select`,{value:e.encoder,onChange:e=>s(`encoder`,e.target.value),children:[(0,x.jsx)(`option`,{value:`internal`,children:n(`TalonFX 內建編碼器（經過齒比）`,`TalonFX built-in encoder (through the gear ratio)`)}),(0,x.jsx)(`option`,{value:`cancoder`,children:n(`CANcoder 絕對編碼器`,`CANcoder absolute encoder`)})]})})]}),e.encoder===`cancoder`&&(0,x.jsx)(o,{label:n(`CANcoder 轉幾圈 : 手臂 1 圈`,`CANcoder turns : 1 arm turn`),value:e.cancoderToArmRatio,onChange:e=>s(`cancoderToArmRatio`,e),unit:`: 1`,min:.01,hint:n(`CANcoder 直接裝在轉軸上就是 1`,`1 if the CANcoder is mounted right on the pivot`)})]}),(0,x.jsx)(`p`,{className:`small muted`,style:{margin:`6px 0 0`},children:e.encoder===`internal`?n(`內建編碼器開機時不知道手臂在哪：開機前手臂要靠在已知角度（例如收起的硬擋），程式把位置設成那個角度。`,`The built-in encoder doesn’t know where the arm is at boot: rest the arm at a known angle before booting (e.g. against the stowed hard stop), and have the code set the position to that angle.`):n(`CANcoder 開機就知道角度。設 MagnetOffset 讓水平讀 0；Phoenix 6 用 FusedCANcoder 把它跟馬達編碼器合在一起。`,`The CANcoder knows the angle at boot. Set MagnetOffset so horizontal reads 0; Phoenix 6 combines it with the motor encoder using FusedCANcoder.`)})]}),(0,x.jsxs)(`fieldset`,{className:`fs`,children:[(0,x.jsx)(`h2`,{className:`h3`,children:n(`手臂與負載`,`Arm and load`)}),(0,x.jsxs)(`div`,{className:`fields`,children:[(0,x.jsx)(o,{label:n(`手臂質量（不含負載）`,`Arm mass (without load)`),value:e.armMass,onChange:e=>s(`armMass`,e),unit:`kg`,min:0,hint:n(`一定要秤：包含轉軸以外會轉的所有東西`,`Must be weighed: everything that rotates except the pivot shaft`)}),(0,x.jsx)(o,{label:n(`手臂長度（轉軸到末端）`,`Arm length (pivot to tip)`),value:e.armLength,onChange:e=>s(`armLength`,e),unit:`m`,min:.01}),(0,x.jsx)(o,{label:n(`轉軸到手臂重心`,`Pivot to arm center of mass`),value:e.cgDistance,onChange:e=>s(`cgDistance`,e),unit:`m`,min:0,hint:n(`均勻的桿子是長度的一半；CAD 可以直接查重心`,`Half the length for a uniform bar; CAD can tell you the center of mass`)}),(0,x.jsx)(o,{label:n(`負載質量（遊戲物件＋夾爪）`,`Load mass (game piece + gripper)`),value:e.payloadMass,onChange:e=>s(`payloadMass`,e),unit:`kg`,min:0}),(0,x.jsx)(o,{label:n(`轉軸到負載`,`Pivot to load`),value:e.payloadDistance,onChange:e=>s(`payloadDistance`,e),unit:`m`,min:0})]})]}),(0,x.jsxs)(`fieldset`,{className:`fs`,children:[(0,x.jsx)(`h2`,{className:`h3`,children:n(`角度範圍（0° = 水平，往上為正）`,`Angle range (0° = horizontal, up is positive)`)}),(0,x.jsxs)(`div`,{className:`fields`,children:[(0,x.jsx)(o,{label:n(`最小角度（收起）`,`Min angle (stowed)`),value:e.minAngle,display:S,onChange:e=>s(`minAngle`,e),unit:`°`,min:-180,max:Math.round(e.maxAngle*S)-C,hint:n(`要比最大角度小至少 ${C}°`,`At least ${C}° below the max angle`)}),(0,x.jsx)(o,{label:n(`最大角度`,`Max angle`),value:e.maxAngle,display:S,onChange:e=>s(`maxAngle`,e),unit:`°`,min:Math.round(e.minAngle*S)+C,max:180,hint:n(`超過 90° 就是轉過直立`,`Over 90° means past vertical`)})]})]}),(0,x.jsxs)(`fieldset`,{className:`fs`,children:[(0,x.jsx)(`h2`,{className:`h3`,children:n(`回授起始值`,`Starting feedback`)}),(0,x.jsx)(`div`,{className:`fields`,children:(0,x.jsx)(o,{label:n(`誤差 1 度時要給幾伏特`,`Volts per 1° of error`),value:i,onChange:a,unit:`V / °`,min:0,max:12,step:.05,hint:n(`先從 0.2–0.5 V/° 開始`,`Start at 0.2–0.5 V/°`)})})]})]})}var T=180/Math.PI,E=n({theory:`理論值`,tuning:`調參建議值`,custom:`自訂`,measured:`實測值`},{theory:`Theory`,tuning:`Tuning suggestion`,custom:`Custom`,measured:`Measured`});function D({ps:e,notes:t,tags:r}){let i=m(e),{kS:a,kG:o,kV:s,kA:c}=e.feedforward,{kP:l,kI:d,kD:f}=e.feedback,p=[[`kS`,h(a,3),`V`,t?.kS??n(`伏特，不用換算`,`volts, no conversion`)],[`kG`,h(o,3),`V`,t?.kG??n(`水平時的值；要乘 cos θ（Arm_Cosine）`,`The horizontal value; multiplied by cos θ (Arm_Cosine)`)],[`kV`,h(s,3),`V/(rad/s)`,`${h(i.slot0.kV,3)} V/rps`],[`kA`,h(c,4),`V/(rad/s²)`,`${h(i.slot0.kA,4)} V/(rps/s)`],[`kP`,h(l,1),`V/rad`,n(`${h(i.slot0.kP,1)} V/rot・每度 ${h(l/T,2)} V`,`${h(i.slot0.kP,1)} V/rot・${h(l/T,2)} V per degree`)],[`kI`,h(d,2),`V/(rad·s)`,t?.kI??`${h(i.slot0.kI,2)} V/(rot·s)`],[`kD`,h(f,3),`V/(rad/s)`,t?.kD??`${h(i.slot0.kD,3)} V/rps`],[n(`巡航角速度`,`Angular cruise velocity`),h(e.motionMagic.cruiseVelocity,2),`rad/s`,`${h(e.motionMagic.cruiseVelocity*T,0)} °/s・${h(i.cruiseVelocity,3)} rps${t?.cruise?`・`+t.cruise:``}`],[n(`角加速度`,`Angular acceleration`),h(e.motionMagic.acceleration,1),`rad/s²`,`${h(i.acceleration,2)} rps/s${t?.accel?`・`+t.accel:``}`]];return(0,x.jsxs)(x.Fragment,{children:[(0,x.jsxs)(`h2`,{children:[n(`參數卡`,`Parameter card`),` `,(0,x.jsx)(`span`,{className:`chip`,children:E[e.source]})]}),(0,x.jsx)(`dl`,{className:`readout`,children:p.map(([e,t,n,i])=>(0,x.jsxs)(`div`,{style:{display:`contents`},children:[(0,x.jsxs)(`dt`,{children:[e,r?.[e]]}),(0,x.jsx)(`dd`,{children:(0,x.jsx)(u,{value:t})}),(0,x.jsx)(`dd`,{className:`u`,children:n}),(0,x.jsx)(`dd`,{className:`rot`,children:i})]},e))}),(0,x.jsx)(`p`,{className:`small muted`,style:{margin:`8px 0 0`},children:n((0,x.jsx)(x.Fragment,{children:`灰字是 Phoenix 6 轉數制：SensorToMechanismRatio 設好後位置單位是「手臂轉幾圈」，1 圈 = 2π rad，kV、kA、kP、kD 乘 2π。GravityType 設 Arm_Cosine，角度 0 要是水平。`}),(0,x.jsx)(x.Fragment,{children:`The gray text is Phoenix 6 rotation-based: with SensorToMechanismRatio set, position is “arm rotations”, 1 rotation = 2π rad, and kV, kA, kP, kD are multiplied by 2π. Set GravityType to Arm_Cosine, and angle 0 must be horizontal.`}))})]})}var O=`package frc.robot.subsystems.arm;

import static edu.wpi.first.units.Units.Second;
import static edu.wpi.first.units.Units.Seconds;
import static edu.wpi.first.units.Units.Volts;

import edu.wpi.first.wpilibj.Alert;
import edu.wpi.first.wpilibj.Alert.AlertType;
import edu.wpi.first.wpilibj.DriverStation;
import edu.wpi.first.wpilibj.Timer;
import edu.wpi.first.wpilibj2.command.Command;
import edu.wpi.first.wpilibj2.command.SubsystemBase;
import edu.wpi.first.wpilibj2.command.sysid.SysIdRoutine;
import org.littletonrobotics.junction.Logger;

/**
 * 手臂子系統。角度一律是弧度，0 = 水平、往上為正。
 * 跟隨誤差過大或失速（有電流、沒速度）持續一段時間就停止，直到 Disable 後重新 Enable。
 *
 * <p>這只是程式保護，不能取代 Driver Station 的 Disable 與急停。
 * 手臂停掉（Neutral）時會因為重力往下掉，Brake 模式只能讓它掉得慢一點，測試時人要離開手臂的掃過範圍。
 */
public class Arm extends SubsystemBase {
  private static final double MAX_FOLLOWING_ERROR_RAD = Math.toRadians(10.0);
  private static final double STALL_CURRENT_AMPS = 50.0;
  private static final double STALL_VELOCITY_RAD_PER_SEC = Math.toRadians(3.0);
  private static final double FAULT_TIME_SEC = 0.3;
  // TODO 依角度範圍修改：SysId 測試到這兩個角度就自動停（留足夠的煞車距離）
  private static final double SYSID_MIN_DEG = -7.0;
  private static final double SYSID_MAX_DEG = 94.4;

  private final ArmIO io;
  private final ArmIOInputsAutoLogged inputs = new ArmIOInputsAutoLogged();
  private final Alert disconnected = new Alert("手臂馬達沒有連線", AlertType.kError);
  private final Alert encoderDisconnected = new Alert("手臂 CANcoder 沒有連線：角度不可信，手臂停止", AlertType.kError);
  private final Alert tripped = new Alert("手臂保護觸發：已停止，Disable 後重新 Enable 才會解除", AlertType.kError);

  private double goalRad = 0.0;
  private double faultSince = Double.NaN;
  private boolean safetyStopped = false;
  /** 正在執行位置指令（Motion Magic）。沒有指令時控制器回報的參考位置是 0，不能拿來比跟隨誤差 */
  private boolean goalActive = false;
  private final SysIdRoutine sysId;

  public Arm(ArmIO io) {
    this.io = io;
    // 單元二：手臂角度範圍小，步階電壓和 ramp 比預設小；每個測試最多 4 秒
    sysId =
        new SysIdRoutine(
            new SysIdRoutine.Config(
                Volts.per(Second).of(0.5),
                Volts.of(2.5),
                Seconds.of(4.0),
                state -> Logger.recordOutput("Arm/SysIdState", state.toString())),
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
    Logger.processInputs("Arm", inputs);
    disconnected.set(!inputs.connected);
    encoderDisconnected.set(!inputs.encoderConnected);

    if (DriverStation.isDisabled()) {
      safetyStopped = false;
      faultSince = Double.NaN;
      goalRad = inputs.positionRad;
      // Disable 時取消位置指令：不然重新 Enable 時馬達控制器會自己繼續跑上一個目標
      if (goalActive) io.stop();
      goalActive = false;
    }
    if (!inputs.encoderConnected) safetyStopped = true;

    boolean followingBad = goalActive && Math.abs(inputs.closedLoopReferenceRad - inputs.positionRad) > MAX_FOLLOWING_ERROR_RAD;
    boolean stalled = Math.abs(inputs.statorCurrentAmps) > STALL_CURRENT_AMPS && Math.abs(inputs.velocityRadPerSec) < STALL_VELOCITY_RAD_PER_SEC;
    if (DriverStation.isEnabled() && (followingBad || stalled)) {
      if (Double.isNaN(faultSince)) faultSince = Timer.getFPGATimestamp();
      if (Timer.getFPGATimestamp() - faultSince > FAULT_TIME_SEC) safetyStopped = true;
    } else {
      faultSince = Double.NaN;
    }
    tripped.set(safetyStopped);
    if (safetyStopped) io.stop();

    Logger.recordOutput("Arm/GoalRad", goalRad);
    Logger.recordOutput("Arm/GoalDeg", Math.toDegrees(goalRad));
    Logger.recordOutput("Arm/PositionDeg", Math.toDegrees(inputs.positionRad));
    Logger.recordOutput("Arm/SafetyStopped", safetyStopped);
  }

  /** 目標角度（rad），會限制在 ArmGains 的範圍內。 */
  public void setGoal(double rad) {
    goalRad = Math.max(Math.toRadians(ArmGains.MIN_ANGLE_DEG), Math.min(Math.toRadians(ArmGains.MAX_ANGLE_DEG), rad));
    if (safetyStopped) return;
    goalActive = true;
    io.setAngle(goalRad);
  }

  public double getAngleRad() {
    return inputs.positionRad;
  }

  public boolean atGoal(double toleranceRad) {
    return Math.abs(goalRad - inputs.positionRad) < toleranceRad;
  }

  /** 轉到指定角度（度），到位（±1°）後結束。 */
  public Command moveToDegrees(double degrees) {
    return runOnce(() -> setGoal(Math.toRadians(degrees)))
        .andThen(run(() -> {}).until(() -> atGoal(Math.toRadians(1.0))))
        .withName("Arm.moveTo");
  }

  /**
   * 錄調參日誌用的測試動作（單元一）：往上、往下、停在不同角度都要有，kG（cos θ）和 kS 才分得開。
   * 一定要有停在水平附近的點，kG 在那裡最明顯。每次到位後停 2 秒。
   * 第一次請先把 Motion Magic 速度與加速度降到 25%。
   */
  public Command tuningRoutine() {
    double lo = ArmGains.MIN_ANGLE_DEG + 10.0;
    double hi = Math.min(ArmGains.MAX_ANGLE_DEG - 10.0, 80.0);
    double[] degrees = {0.0, hi, 0.0, (lo + hi) / 2.0, lo, 0.0};
    Command c = runOnce(() -> {});
    for (double d : degrees) {
      c = c.andThen(moveToDegrees(d).withTimeout(4.0)).andThen(run(() -> {}).withTimeout(2.0));
    }
    return c.withName("Arm.tuningRoutine");
  }

  /**
   * SysId 準靜態測試（單元二）：電壓每秒加 0.5 V，量 kS、kG、kV。
   * 手臂的 kG 會隨角度變（cos θ），分析時要選 Arm 模式。接近角度範圍兩端會自動停。
   * 綁在 whileTrue，放開按鈕就停。
   */
  public Command sysIdQuasistatic(SysIdRoutine.Direction direction) {
    return sysIdCommand(sysId.quasistatic(direction), direction);
  }

  /** SysId 動態測試（單元二）：直接給 2.5 V，量 kA。 */
  public Command sysIdDynamic(SysIdRoutine.Direction direction) {
    return sysIdCommand(sysId.dynamic(direction), direction);
  }

  private Command sysIdCommand(Command test, SysIdRoutine.Direction direction) {
    boolean up = direction == SysIdRoutine.Direction.kForward;
    return test.until(() -> up ? inputs.positionRad > Math.toRadians(SYSID_MAX_DEG) : inputs.positionRad < Math.toRadians(SYSID_MIN_DEG))
        .beforeStarting(() -> goalActive = false)
        .finallyDo(() -> io.stop())
        .withName("Arm.sysId");
  }
}
`,k=`package frc.robot.subsystems.arm;

import org.littletonrobotics.junction.AutoLog;

/**
 * 手臂硬體介面（隊上 IO 架構）。
 *
 * <p>角度一律是弧度，0 = 水平、往上為正。欄位名稱就是日誌裡的名稱：
 * AdvantageKit 會記成 /Arm/PositionRad 等，網站的欄位對應會自動認得。
 */
public interface ArmIO {
  @AutoLog
  class ArmIOInputs {
    public boolean connected = false;
    /** 用 CANcoder 時，CANcoder 有沒有連線（沒用時一直是 true） */
    public boolean encoderConnected = true;
    public double positionRad = 0.0;
    public double velocityRadPerSec = 0.0;
    /** Motion Magic 目前的參考角度（不是最終目標），調參分析用 */
    public double closedLoopReferenceRad = 0.0;
    public double closedLoopReferenceSlopeRadPerSec = 0.0;
    public double appliedVolts = 0.0;
    public double statorCurrentAmps = 0.0;
    public double supplyVoltage = 0.0;
    /** 回授輸出 P + I + D（V）。網站看它偏哪一邊來判斷前饋準不準 */
    public double closedLoopOutputVolts = 0.0;
    /** 前饋輸出 kS + kG·cos θ + kV + kA（V）＝ 閉迴路總輸出 − 回授 */
    public double closedLoopFeedForwardVolts = 0.0;
  }

  default void updateInputs(ArmIOInputs inputs) {}

  /** Motion Magic 轉到指定角度（rad，0 = 水平）。 */
  default void setAngle(double rad) {}

  /** 開迴路電壓（方向測試、SysId 用，請用很小的電壓）。 */
  default void setVoltage(double volts) {}

  default void stop() {}

  /** 把目前角度設成指定值（只有內建編碼器需要；CANcoder 是絕對角度，不用設）。 */
  default void resetAngle(double rad) {}
}
`,A=`package frc.robot.subsystems.arm;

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
 * SPARK MAX 實作（REVLib 2026，MAXMotion 位置控制 + kCos 重力前饋，閉迴路在 SPARK 上執行）。
 *
 * <p>只支援內建編碼器：開機時手臂要靠在 {@link #BOOT_ANGLE_DEG}（通常是下方硬擋），程式把位置設成那個角度，
 * kCos 才會用對 cos θ（0 = 水平）。要用絕對編碼器請改接 REV Through Bore Encoder，
 * 並把 feedbackSensor 改成 kAbsoluteEncoder（零點和換算要自己確認）。
 * 參數的最終依據是 {@link ArmRevConfig}（由網站產生後 commit）。
 *
 * <p>跟 TalonFX 版不一樣的地方（上機前要知道）：
 * <ul>
 *   <li>SPARK 不回報 P、I、D 與前饋各是多少伏特，所以 {@code closedLoopOutputVolts}、
 *       {@code closedLoopFeedForwardVolts} 一律是 0；網站 2F 會改用「輸出電壓 − 目前參數算的前饋」估回授。
 *   <li>REVLib 2026 的電腦模擬（SparkSim）把 kI、kD 當成「每秒」算，實機是每毫秒：這兩個值不要用電腦模擬調。
 *   <li>這份編譯過、也在 REV 的電腦模擬跑過，但沒有在真機上測過：第一次上機用很低的速度、很小的行程，確認方向和單位再放大。
 *   <li>手臂斷電或保護觸發時會因重力往下掉，測試時人不可以站在手臂掃過的範圍。
 * </ul>
 */
public class ArmIOSparkMax implements ArmIO {
  // TODO 依實際接線與機構修改
  private static final int MOTOR_ID = 30;
  private static final int SMART_CURRENT_LIMIT = 60;
  /** 開機時手臂所在的角度（度，0 = 水平），要靠在這個角度再開機 */
  private static final double BOOT_ANGLE_DEG = -20.0;
  /** 軟體限位離範圍兩端內縮多少度 */
  private static final double SOFT_LIMIT_MARGIN_DEG = 3.0;

  private final SparkMax motor = new SparkMax(MOTOR_ID, MotorType.kBrushless);
  private final RelativeEncoder encoder = motor.getEncoder();
  private final SparkClosedLoopController controller = motor.getClosedLoopController();
  private final SparkMaxConfig config = ArmRevConfig.config();
  private boolean connected = true;

  public ArmIOSparkMax() {
    config.idleMode(IdleMode.kBrake).smartCurrentLimit(SMART_CURRENT_LIMIT).inverted(false); // TODO 單元零：確認正電壓往上抬
    config.softLimit
        .forwardSoftLimit((ArmRevConfig.MAX_ANGLE_DEG - SOFT_LIMIT_MARGIN_DEG) / 360.0)
        .forwardSoftLimitEnabled(true)
        .reverseSoftLimit((ArmRevConfig.MIN_ANGLE_DEG + SOFT_LIMIT_MARGIN_DEG) / 360.0)
        .reverseSoftLimitEnabled(true);
    for (int i = 0; i < 3; i++) {
      if (motor.configure(config, ResetMode.kResetSafeParameters, PersistMode.kNoPersistParameters) == REVLibError.kOk) break;
      if (i == 2) {
        connected = false;
        System.err.println("[Arm] SPARK " + MOTOR_ID + " 設定失敗，檢查 CAN");
      }
    }
    // 開機位置當成 BOOT_ANGLE_DEG（手臂要靠在那裡再開機）
    encoder.setPosition(BOOT_ANGLE_DEG / 360.0);
  }

  @Override
  public void updateInputs(ArmIOInputs inputs) {
    double r = 2.0 * Math.PI; // 手臂 1 圈 = 2π rad
    double bus = motor.getBusVoltage();
    inputs.connected = connected && bus > 0.0;
    inputs.encoderConnected = true;
    inputs.positionRad = encoder.getPosition() * r;
    inputs.velocityRadPerSec = encoder.getVelocity() * r;
    inputs.closedLoopReferenceRad = controller.getMAXMotionSetpointPosition() * r;
    inputs.closedLoopReferenceSlopeRadPerSec = controller.getMAXMotionSetpointVelocity() * r;
    inputs.appliedVolts = motor.getAppliedOutput() * bus;
    inputs.statorCurrentAmps = motor.getOutputCurrent();
    inputs.supplyVoltage = bus;
    // SPARK 不回報回授與前饋各是多少伏特
    inputs.closedLoopOutputVolts = 0.0;
    inputs.closedLoopFeedForwardVolts = 0.0;
  }

  @Override
  public void setAngle(double rad) {
    controller.setSetpoint(rad / (2.0 * Math.PI), ControlType.kMAXMotionPositionControl);
  }

  @Override
  public void setVoltage(double volts) {
    motor.setVoltage(volts);
  }

  @Override
  public void stop() {
    motor.stopMotor();
  }

  @Override
  public void resetAngle(double rad) {
    encoder.setPosition(rad / (2.0 * Math.PI));
  }
}
`,j=`src/main/java/frc/robot/subsystems/arm`,M=180/Math.PI,N=e=>Math.round(e*10)/10;function P(e,t=new Date){let n=e.mechanism,r=n.minAngle*M,i=n.maxAngle*M,a=i-r,o=N(r+a*.1),s=N(r+a*.88),c=n.encoder===`cancoder`,u=A;u=d(u,`SMART_CURRENT_LIMIT`,n.statorCurrentLimit),u=f(u,`BOOT_ANGLE_DEG`,N(r));let p=O;p=f(p,`SYSID_MIN_DEG`,o),p=f(p,`SYSID_MAX_DEG`,s),p=f(p,`STALL_CURRENT_AMPS`,l(n.statorCurrentLimit)),p=p.replaceAll(`ArmGains`,`ArmRevConfig`);let m=N(Math.min(i-10,Math.max(r+10,45)));return{entries:[{path:`README.md`,content:`# 手臂子系統：REV SPARK 版（由手臂調參工作站產生）

產生時間：${t.toISOString()}
參數來源：${e.note??e.source}

把 \`src/\` 整個複製到機器人專案（WPILib 2026、REVLib 2026、AdvantageKit）。

> 用 REVLib 2026 編譯過，也在 REV 的模擬器跑過，但**沒有在真機上測過。** 第一次上機用很低的速度、很小的行程，確認方向和單位再放大。
> REVLib 版本不同方法名稱可能不同，以你們專案的版本為準；編譯不過就照錯誤訊息改。

## 已經填好的
- ArmRevConfig.java：kS、kV、kA、kCos（重力 kG·cos θ）、kP、kI、kD、MAXMotion 巡航速度與加速度、齒比 ${n.gearRatio}、角度範圍 ${N(r)}° – ${N(i)}°
- ArmIOSparkMax.java：電流限制 ${Math.round(n.statorCurrentLimit)} A、軟體限位（範圍兩端各內縮 3°）、Brake；開機時手臂要靠在 ${N(r)}°（BOOT_ANGLE_DEG）
- Arm.java：跟隨誤差／失速保護、SysId（${o}° – ${s}° 之間自動停）。跟 Phoenix 版是同一份

${c?`> 你在網站選了 CANcoder：SPARK 讀不到它，這份只用內建編碼器。要用絕對編碼器請改接 REV Through Bore Encoder，並自己確認零點和換算。

`:``}## 一定要自己改（程式裡標了 TODO）
- CAN ID
- 馬達方向（inverted）：正電壓要讓手臂往上抬（照網站 4F 單元零）
- 開機前把手臂靠在下方硬擋（BOOT_ANGLE_DEG）；開機位置不對，kCos 的 cos θ 會整個錯（3F 情境「編碼器零點不在水平」）
- P、I、D 的單位：程式假設 SPARK 的 PID 輸出是工作週期（所以網站的 V 增益除以 12），kI、kD 用毫秒算（kI 再除以 1000、kD 再乘以 1000，照 REV 單位表），上機前確認
- 上機前做完單元零；程式的保護不能取代 Driver Station 的 Disable 與急停
- 手臂斷電或保護觸發時會因重力往下掉，測試時人不可以站在手臂的掃過範圍

## 跟 Phoenix 版不一樣的地方
- SPARK 不回報 P、I、D 與前饋各是多少伏特：日誌裡 \`ClosedLoopOutputVolts\`、\`ClosedLoopFeedForwardVolts\` 一律是 0，網站 2F 會改用「輸出電壓 − 目前參數算的前饋」估回授，匯入後「機器人上當時的參數」要選對
- REVLib 模擬器把 kI、kD 當成每秒（單位表是每毫秒）：在模擬裡測 kI、kD 結果會差很多，不要拿來調參
- 沒有 JSON 覆寫參數和 LoggedTunableNumber 即時調參；要改參數就重新產生 ArmRevConfig.java 再 commit

## 按鍵綁定範例（RobotContainer）
\`\`\`java
controller.a().onTrue(arm.moveToDegrees(0.0));
controller.y().onTrue(arm.moveToDegrees(${m}));
// 測試分支才綁：
controller.povUp().whileTrue(arm.sysIdQuasistatic(SysIdRoutine.Direction.kForward));
\`\`\`
`},{path:`${j}/Arm.java`,content:p},{path:`${j}/ArmIO.java`,content:k},{path:`${j}/ArmIOSparkMax.java`,content:u},{path:`${j}/ArmRevConfig.java`,content:v(e,t)}],sysIdMinDeg:o,sysIdMaxDeg:s}}function F(e,t=new Date){return s(P(e,t).entries,t)}var I=180/Math.PI;function L(){let{go:e}=t(),{arm:r,setArm:o,voltsPerDeg:s,setVoltsPerDeg:l,ff:u,theory:d,setCustom:f,setSource:m}=a(),S=t=>{t?(f({...d,source:`custom`,createdAt:new Date().toISOString()}),m(`custom`)):m(`theory`),e(`sim`)};return(0,x.jsxs)(`section`,{"aria-labelledby":`t-arm-calc`,children:[(0,x.jsx)(`div`,{className:`head`,children:(0,x.jsxs)(`div`,{children:[(0,x.jsx)(`h1`,{id:`t-arm-calc`,children:n(`手臂・計算參數`,`Arm · Calculate gains`)}),(0,x.jsxs)(`p`,{className:`lead`,children:[n(`填入手臂的機構資料，右邊的參數卡會即時更新。數字怎麼來的，到「教學關卡」一步一步看。`,`Enter the arm’s mechanism data and the parameter card on the right updates immediately. To see where each number comes from, work through the “Lessons” page step by step.`),` `,(0,x.jsx)(y,{section:b.calc})]})]})}),(0,x.jsx)(g,{}),(0,x.jsxs)(`div`,{className:`grid2`,children:[(0,x.jsx)(`div`,{className:`stack`,children:(0,x.jsx)(w,{m:r,onChange:o,voltsPerDeg:s,onVoltsPerDeg:l})}),(0,x.jsxs)(`aside`,{className:`panel card-param`,"aria-live":`polite`,children:[(0,x.jsx)(D,{ps:d,tags:Object.fromEntries(c.map(e=>{let t=e.name===n(`巡航速度`,`Cruise velocity`)?n(`巡航角速度`,`Angular cruise velocity`):e.name===n(`加速度`,`Acceleration`)?n(`角加速度`,`Angular acceleration`):e.name;return[t,(0,x.jsx)(`span`,{className:`src-mini src-`+e.kind,title:p[e.kind].label,children:p[e.kind].short},t)]})),notes:{kS:u.kS>0?n(`你量到的值（機構資料「馬達」那一欄）`,`Your measured value (the “Motor” section of the mechanism data)`):n(`公式算不出，一定要上機量`,`Can’t be calculated; you must measure it on the robot`),kI:n(`預設 0，穩態誤差先查 kG、零點、負載`,`Default 0; for steady-state error check kG, zero and load first`),kD:n(`到位後振盪時再加`,`Add it if it oscillates after arriving`),cruise:u.maxVelocity>0?n(`上限 ${h(u.maxVelocity*I,0)} °/s 的 75%${u.frictionIncluded?`（已扣 kS）`:`（沒扣摩擦）`}`,`75% of the ${h(u.maxVelocity*I,0)} °/s limit${u.frictionIncluded?` (kS subtracted)`:` (friction not subtracted)`}`):n(`動不了，0.1 只是佔位，不要用`,`can’t move; 0.1 is a placeholder, don’t use it`),accel:u.maxAccelUp>0?n(`上限的 75%${u.frictionIncluded?`（已扣 kS）`:``}`,`75% of the limit${u.frictionIncluded?` (kS subtracted)`:``}`):n(`往上加速不起來，0.1 只是佔位，不要用`,`can’t accelerate up; 0.1 is a placeholder, don’t use it`)}}),(0,x.jsxs)(`dl`,{className:`small arm-derived`,children:[(0,x.jsx)(`dt`,{children:n(`水平重力力矩`,`Gravity torque at horizontal`)}),(0,x.jsxs)(`dd`,{children:[h(u.gravityTorque,2),` N·m`]}),(0,x.jsx)(`dt`,{children:n(`轉動慣量`,`Moment of inertia`)}),(0,x.jsxs)(`dd`,{children:[h(u.inertia,3),` kg·m²`]})]}),u.warnings.map(e=>(0,x.jsx)(`div`,{className:`warn`,children:e},e)),(0,x.jsxs)(`div`,{className:`row`,style:{marginTop:12},children:[(0,x.jsx)(`button`,{className:`btn primary`,type:`button`,onClick:()=>S(!1),children:n(`送到模擬`,`Send to sim`)}),(0,x.jsx)(`button`,{className:`btn`,type:`button`,onClick:()=>S(!0),title:n(`複製一份當「自訂」，在模擬裡自由改`,`Copy as “Custom” and change it freely in the sim`),children:n(`複製成自訂再模擬`,`Copy as custom and simulate`)})]}),(0,x.jsx)(`p`,{className:`small muted`,style:{margin:`8px 0 0`},children:n((0,x.jsx)(x.Fragment,{children:`參數名稱旁的小字是它怎麼來的：算、算＋量、量、調、限制（游標停在上面看說明）。分類跟電梯一樣，完整對照表在電梯的 1F。`}),(0,x.jsx)(x.Fragment,{children:`The small tag next to each gain says where it comes from: calc, calc + measure, measure, tune, limit (hover for details). The categories are the same as the elevator; the full table is on the elevator’s 1F.`}))})]})]}),(0,x.jsxs)(`details`,{className:`panel scen`,style:{marginTop:20},children:[(0,x.jsxs)(`summary`,{children:[(0,x.jsx)(`b`,{children:n(`REV SPARK 設定`,`REV SPARK config`)}),(0,x.jsx)(`span`,{className:`small muted`,children:n(`用 SPARK MAX／Flex 的隊伍：把上面的參數卡轉成 REVLib 設定檔。`,`For teams on SPARK MAX / Flex: turn the parameter card above into a REVLib config file.`)})]}),(0,x.jsx)(`div`,{style:{marginTop:12},children:(0,x.jsx)(_,{code:v(d),label:`ArmRevConfig.java`,onDownloadZip:()=>i(`arm-rev-subsystem.zip`,new Blob([F(d)],{type:`application/zip`}))})})]})]})}export{L as ArmCalcPage};