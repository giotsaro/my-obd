// Adds the card to the Xcode project as an app extension. It has no entitlements, so it can be signed with a free Apple ID.
const fs = require('fs');
const path = require('path');
const { withDangerousMod, withInfoPlist, withXcodeProject } = require('expo/config-plugins');

const TARGET = 'CarCardExtension';
const FILES = { 'CarCard.swift': 'card', 'CarAttributes.swift': 'ios', 'Info.plist': 'card' };

module.exports = (config) => {
  config = withInfoPlist(config, (c) => {
    c.modResults.NSSupportsLiveActivities = true;
    c.modResults.NSSupportsLiveActivitiesFrequentUpdates = true;
    return c;
  });
  config = withDangerousMod(config, [
    'ios',
    (c) => {
      const to = path.join(c.modRequest.platformProjectRoot, TARGET);
      fs.mkdirSync(to, { recursive: true });
      for (const [file, from] of Object.entries(FILES)) fs.copyFileSync(path.join(__dirname, from, file), path.join(to, file));
      return c;
    },
  ]);
  return withXcodeProject(config, (c) => {
    const project = c.modResults;
    if (project.pbxTargetByName(TARGET)) return c;
    const objects = project.hash.project.objects;
    // Without these the library silently leaves out the dependency.
    objects.PBXTargetDependency ??= {};
    objects.PBXContainerItemProxy ??= {};
    const sources = Object.keys(FILES).filter((f) => f.endsWith('.swift'));
    const group = project.addPbxGroup(Object.keys(FILES), TARGET, TARGET);
    project.addToPbxGroup(group.uuid, project.getFirstProject().firstProject.mainGroup);
    const target = project.addTarget(TARGET, 'app_extension', TARGET, `${c.ios.bundleIdentifier}.card`);
    project.addBuildPhase(sources, 'PBXSourcesBuildPhase', 'Sources', target.uuid);
    project.addBuildPhase([], 'PBXFrameworksBuildPhase', 'Frameworks', target.uuid);
    project.addBuildPhase([], 'PBXResourcesBuildPhase', 'Resources', target.uuid);
    // The library puts the copying of the card last. After script phases Xcode can take that for a dependency cycle.
    const phases = project.getFirstTarget().firstTarget.buildPhases;
    const copy = phases.findIndex((p) => objects.PBXCopyFilesBuildPhase?.[p.value]);
    const resources = phases.findIndex((p) => objects.PBXResourcesBuildPhase[p.value]);
    phases.splice(resources + 1, 0, ...phases.splice(copy, 1));
    for (const x of Object.values(project.pbxXCBuildConfigurationSection())) {
      if (x.buildSettings?.PRODUCT_NAME !== `"${TARGET}"`) continue;
      Object.assign(x.buildSettings, {
        INFOPLIST_FILE: `${TARGET}/Info.plist`,
        GENERATE_INFOPLIST_FILE: 'NO',
        IPHONEOS_DEPLOYMENT_TARGET: '16.4',
        SWIFT_VERSION: '5.0',
        TARGETED_DEVICE_FAMILY: '"1,2"',
        MARKETING_VERSION: c.version,
        CURRENT_PROJECT_VERSION: c.ios.buildNumber ?? '1',
        APPLICATION_EXTENSION_API_ONLY: 'YES',
        SKIP_INSTALL: 'YES',
        CODE_SIGN_STYLE: 'Automatic',
      });
    }
    return c;
  });
};
