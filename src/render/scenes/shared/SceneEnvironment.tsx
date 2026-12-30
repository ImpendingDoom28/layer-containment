import { PlanetVeins } from "../../entities/effects/PlanetVeins";
import { PlanetAtmosphere } from "../../entities/effects/PlanetAtmosphere";
import { PlanetClouds } from "../../entities/effects/PlanetClouds";
import { Ground, type GroundProps } from "./Ground";
import { Light } from "./Light";
import { Skybox } from "./Skybox";

export const SceneEnvironment = ({
  introGate = false,
}: {
  introGate?: boolean;
}) => (
  <>
    <Skybox introGate={introGate} />
    <Light />
  </>
);

// Keep these under the menu spin group. The editor supplies its own draft terrain.
export const PlanetSurface = ({ waters }: Pick<GroundProps, "waters">) => (
  <>
    <Ground waters={waters} />
    <PlanetVeins />
    <PlanetAtmosphere />
    <PlanetClouds />
  </>
);
