import {it,expect,vi} from "vitest";
import {getCustomization,setCustomization} from "@/console/customization";

it("keeps the previous customization when storage is full",()=>{
  setCustomization("fixture",{cover:"before"});
  const spy=vi.spyOn(Storage.prototype,"setItem").mockImplementation(()=>{throw Error("quota");});
  try {
    expect(setCustomization("fixture",{cover:"after"})).toBe(false);
    expect(getCustomization("fixture").cover).toBe("before");
  } finally {spy.mockRestore();}
});
