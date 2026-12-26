var betaUnzipFileSelector = createBetaUnzipFileSelector()
var betaUnzipZipFileClass = Packages.net.lingala.zip4j.core.ZipFile

function createBetaUnzipFileSelector() {
  function getParentDirectory(path) {
    return new java.io.File(path).parent
  }

  function FileChooser(options) {
    this.options = options
    this.data = []
    this.selectedPosition = -1
    this.view = this.renderView()
  }

  FileChooser.prototype.xml = '<vertical>' +
    '<list id="fileList">' +
    '<horizontal w="*">' +
    '<checkbox id="checkbox" visibility="{{this.checkable ? \'visible\' : \'gone\'}}" checked="{{this.checked}}" />' +
    '<img src="@drawable/{{this.icon}}" w="40dp" h="40dp" scaleType="fitXY" tint="{{this.tint}}" />' +
    '<text text="{{this.fileName}}" h="*" textSize="16sp" textColor="#373737" marginLeft="8dp" gravity="center" maxLines="1" ellipsize="end" />' +
    '</horizontal>' +
    '</list>' +
    '</vertical>'

  FileChooser.prototype.renderView = function () {
    var chooserView = ui.inflate(this.xml)
    var chooser = this

    chooserView.fileList.on('item_bind', function (itemView, itemHolder) {
      itemView.checkbox.on('check', function (checked) {
        var position = itemHolder.position
        if (checked) {
          chooser.selectFile(position)
        } else {
          chooser.unselectFile(position)
        }
      })
    })

    chooserView.fileList.on('item_click', function (item) {
      var itemView = arguments[2]
      if (item.fileName === '..') {
        chooser.up()
      } else if (item.isDir) {
        chooser.setCurrentDir(files.join(chooser.currentDir, item.fileName))
      } else {
        itemView.checkbox.toggle()
      }
    })

    return chooserView
  }

  FileChooser.prototype.selectFile = function (position) {
    var adapter = this.view.fileList.adapter
    var previousPosition = this.selectedPosition
    if (previousPosition >= 0) {
      this.data[previousPosition].checked = false
      adapter.notifyItemChanged(previousPosition)
    }
    this.selectedPosition = position
  }

  FileChooser.prototype.unselectFile = function (position) {
    if (this.selectedPosition === position) {
      this.selectedPosition = -1
    }
  }

  FileChooser.prototype.listFiles = function (directory) {
    var chooserOptions = this.options
    var filter = chooserOptions.filter || null
    var fileNames = files.listDir(directory, function (name) {
      return !filter || filter(name, directory)
    }) || []

    var entries = Array.prototype.map.call(fileNames, function (name) {
      var path = files.join(directory, name)
      var isDirectory = files.isDir(path)
      return {
        fileName: name,
        checkable: isDirectory ? chooserOptions.canChooseDir : chooserOptions.canChooseFile,
        icon: isDirectory ? 'ic_folder_black_48dp' : 'ic_insert_drive_file_black_48dp',
        tint: isDirectory ? '#ffca28' : '#e0e0e0',
        checked: false,
        isDir: isDirectory
      }
    })

    entries.sort(function (left, right) {
      if (left.isDir !== right.isDir) {
        return right.isDir - left.isDir
      }
      return left.fileName.localeCompare(right.fileName)
    })

    var parent = getParentDirectory(directory)
    if (parent !== null && parent !== '/' && parent !== '/storage/emulated/') {
      entries.splice(0, 0, {
        fileName: '..',
        checkable: false,
        icon: 'ic_folder_black_48dp',
        tint: '#ffca28',
        checked: false,
        isDir: true
      })
    }
    return entries
  }

  FileChooser.prototype.setCurrentDir = function (directory) {
    this.currentDir = directory
    this.selectedPosition = -1
    this.data = this.listFiles(directory)
    this.view.fileList.setDataSource(this.data)
  }

  FileChooser.prototype.getSelectedFile = function () {
    if (this.selectedPosition < 0) {
      return this.options.canChooseDir ? this.currentDir : null
    }
    return files.join(this.currentDir, this.data[this.selectedPosition].fileName)
  }

  FileChooser.prototype.up = function () {
    var parent = getParentDirectory(this.currentDir)
    if (parent !== null && parent !== '/' && parent !== '/storage/emulated/') {
      this.setCurrentDir(parent)
    }
  }

  function FileSelectorBuilder(options) {
    this.options = Object.assign({}, options)
    this.fillOptions()
  }

  FileSelectorBuilder.prototype.fillOptions = function () {
    var options = this.options
    var selectableTypes = options.canChoose || []
    options.dir = files.path(options.dir)
    options.canChooseFile = selectableTypes.indexOf('file') >= 0
    options.canChooseDir = selectableTypes.indexOf('dir') >= 0
    options.wrapInScrollView = false
    options.title = options.title || '选择文件(夹)'
    options.positive = options.positive || '确定'
  }

  FileSelectorBuilder.prototype.build = function () {
    var options = this.options
    var fileChooser = new FileChooser(options)
    fileChooser.setCurrentDir(options.dir)
    options.customView = fileChooser.view

    return dialogs.build(options).on('positive', function () {
      var selectedFile = fileChooser.getSelectedFile()
      if (options.fileCallback) {
        options.fileCallback(selectedFile)
      }
    })
  }

  return {
    build: function (options) {
      return new FileSelectorBuilder(options).build()
    }
  }
}

function unzipBetaArchive(zipFilePath, destinationPath) {
  var betaZipFile = new betaUnzipZipFileClass(files.path(zipFilePath))
  betaZipFile.setFileNameCharset('utf-8')
  betaZipFile.extractAll(files.path(destinationPath))
}

function selectBetaZipFile() {
  betaUnzipFileSelector.build({
    title: '请选择内测zip文件',
    dir: files.cwd(),
    canChoose: ['file'],
    filter: function (name, directory) {
      return name.endsWith('.zip') || files.isDir(files.join(directory, name))
    },
    fileCallback: function (zipFilePath) {
      if (!zipFilePath) {
        toastLog('未选择zip文件')
        return
      }
      if (!files.exists(zipFilePath)) {
        console.error('文件路径不存在：', zipFilePath)
        toastLog('内测文件不存在，请确认')
        return
      }
      selectBetaDestination(zipFilePath)
    }
  }).show()
}

function selectBetaDestination(zipFilePath) {
  betaUnzipFileSelector.build({
    title: '请选择解压所在文件夹',
    dir: files.cwd(),
    canChoose: ['dir'],
    filter: function (name, directory) {
      return files.isDir(files.join(directory, name))
    },
    fileCallback: function (destinationPath) {
      if (!destinationPath) {
        toastLog('未选择解压文件夹')
        return
      }
      confirmBetaUnzip(zipFilePath, destinationPath)
    }
  }).show()
}

function confirmBetaUnzip(zipFilePath, destinationPath) {
  dialogs.build({
    title: '解压确认',
    content: '将解压并覆盖到：' + destinationPath,
    positive: '确认',
    positiveColor: '#f9a01c',
    negative: '取消',
    negativeColor: 'red',
    cancelable: false
  }).on('positive', function () {
    startBetaUnzip(zipFilePath, destinationPath)
  }).on('negative', function () {
    exit()
  }).show()
}

function startBetaUnzip(zipFilePath, destinationPath) {
  threads.start(function () {
    var startTime = new Date().getTime()
    var progressDialog = dialogs.build({
      cancelable: false,
      negative: '取消',
      title: '正在解压',
      content: '解压中，请稍等...'
    }).on('negative', function () {
      exit()
    }).show()

    try {
      toastLog('解压中，请稍等')
      unzipBetaArchive(zipFilePath, destinationPath)
      toastLog('解压完毕耗时' + (new Date().getTime() - startTime) + 'ms')
    } catch (error) {
      console.error('解压内测文件失败：', error)
      toastLog('解压失败，请查看日志')
    } finally {
      progressDialog.dismiss()
    }
  })
}

selectBetaZipFile()
